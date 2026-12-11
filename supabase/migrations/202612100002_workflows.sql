create schema if not exists private;
revoke all on schema private from public;
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(auth.jwt()->>'aal'='aal2' and exists(select 1 from public.profiles where id=auth.uid() and role='ADMIN' and deleted_at is null),false)
$$;
create function public.is_business_member(p_business uuid,p_role public.member_role default 'VIEWER') returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.business_members m join public.profiles p on p.id=m.user_id
    where m.business_id=p_business and m.user_id=auth.uid() and m.role>=p_role and p.deleted_at is null)
$$;
create function public.event_visible(p_event uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.events e join public.businesses b on b.id=e.business_id
    where e.id=p_event and b.status='APPROVED' and e.status in ('SCHEDULED','ACTIVE','CLOSED','DRAWING','DRAWN','COMPLETED'))
$$;
create function private.signup() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not coalesce(new.raw_user_meta_data @> '{"age_verified":true,"terms":true,"privacy":true}',false) then
    raise exception 'AGE_AND_CONSENT_REQUIRED';
  end if;
  insert into public.profiles(id,nickname,age_verified_at)
    values(new.id,left(coalesce(nullif(trim(new.raw_user_meta_data->>'nickname'),''),'참여자'),30),now());
  insert into public.user_consents(user_id,kind,version)
    select new.id,kind,'2026-12-10' from unnest(array['TERMS','PRIVACY','MARKETING']) kind
    where kind<>'MARKETING' or new.raw_user_meta_data @> '{"marketing":true}';
  return new;
end $$;
create trigger on_user_signup after insert on auth.users for each row execute function private.signup();

create function private.audit_hash(p_id bigint,p_actor uuid,p_action text,p_target uuid,p_payload jsonb,p_at timestamptz,p_previous text)
returns text language sql stable set search_path='' as $$
  select encode(extensions.digest(convert_to(jsonb_build_array(p_id,p_actor,p_action,p_target,p_payload,extract(epoch from p_at),p_previous)::text,'UTF8'),'sha256'),'hex')
$$;
create function private.audit_insert() returns trigger language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pick_number_audit',0));
  new.id := nextval(pg_get_serial_sequence(format('public.%I',tg_table_name),'id')::regclass);
  execute format('select row_hash from public.%I order by id desc limit 1',tg_table_name) into new.prev_hash;
  new.prev_hash := coalesce(new.prev_hash,'');
  new.row_hash := private.audit_hash(new.id,new.actor,new.action,new.target,new.payload,new.created_at,new.prev_hash);
  return new;
end $$;
create function private.immutable_row() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'IMMUTABLE_ROW'; end $$;
create trigger admin_hash before insert on public.admin_logs for each row execute function private.audit_insert();
create trigger draw_hash before insert on public.draw_audit_logs for each row execute function private.audit_insert();
create trigger admin_append_only before update or delete on public.admin_logs for each row execute function private.immutable_row();
create trigger draw_append_only before update or delete on public.draw_audit_logs for each row execute function private.immutable_row();
create trigger candidates_append_only before update or delete on public.draw_candidates for each row execute function private.immutable_row();
create trigger results_append_only before update or delete on public.draw_results for each row execute function private.immutable_row();
create trigger snapshots_append_only before update or delete on public.event_snapshots for each row execute function private.immutable_row();

create function private.audit(p_action text,p_target uuid,p_payload jsonb default '{}') returns void language sql set search_path='' as $$
  insert into public.admin_logs(actor,action,target,payload) values(auth.uid(),p_action,p_target,p_payload)
$$;
create function public.verify_audit_log() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select jsonb_object_agg(source,valid) into result from (
    select source,bool_and(prev_hash=expected and row_hash=private.audit_hash(id,actor,action,target,payload,created_at,prev_hash)) valid
    from (select *,lag(row_hash,1,'') over(partition by source order by id) expected from (
      select 'admin' source,a.* from public.admin_logs a union all select 'draw',d.* from public.draw_audit_logs d
    ) logs) ordered group by source
  ) checks;
  return '{"admin":true,"draw":true}'::jsonb || coalesce(result,'{}');
end $$;

create function private.limit_write(p_actor text,p_action text,p_limit integer) returns boolean language sql set search_path='' as $$
  insert into public.rate_limit_buckets values(p_actor,p_action,date_trunc('minute',clock_timestamp()),1)
  on conflict(actor,action,bucket) do update set hits=public.rate_limit_buckets.hits+1 returning hits<=p_limit
$$;
create function private.reserve(p_event public.events) returns void language plpgsql set search_path='' as $$
declare s public.subscriptions; p public.plans; ticket public.entitlements; period text; event_total bigint; entry_total bigint;
begin
  select * into strict s from public.subscriptions where business_id=p_event.business_id for update;
  select * into p from public.plans where code=case when s.active_until is null or s.active_until>p_event.start_at then s.plan_code else 'FREE' end;
  if p_event.max_entries>p.max_entries_per_event then
    select x.* into ticket from public.entitlements x join public.plans q on q.code=x.plan_code
      where x.business_id=p_event.business_id and x.event_id is null and q.max_entries_per_event>=p_event.max_entries order by x.created_at limit 1 for update of x;
  end if;
  if ticket.id is null then
    period := case p.period when 'LIFETIME' then 'LIFETIME' when 'MONTH' then to_char(p_event.start_at at time zone 'Asia/Seoul','YYYY-MM') else p_event.id::text end;
    select coalesce(sum(case kind when 'RESERVE' then 1 else -1 end),0),coalesce(sum(case kind when 'RESERVE' then entries else -entries end),0)
      into event_total,entry_total from public.usage_records where business_id=p_event.business_id and period_key=period;
    if p_event.max_entries>p.max_entries_per_event or event_total>=p.max_events_per_period or
       (p.max_entries_per_period is not null and entry_total+p_event.max_entries>p.max_entries_per_period) then
      select x.* into ticket from public.entitlements x join public.plans q on q.code=x.plan_code
        where x.business_id=p_event.business_id and x.event_id is null and q.max_entries_per_event>=p_event.max_entries order by x.created_at limit 1 for update of x;
      if ticket.id is null then raise exception 'PLAN_LIMIT'; end if;
    end if;
  end if;
  if ticket.id is not null then
    update public.entitlements set event_id=p_event.id where id=ticket.id;
    period:=p_event.id::text;
  end if;
  insert into public.usage_records(business_id,event_id,plan_code,period_key,kind,entries)
    values(p_event.business_id,p_event.id,coalesce(ticket.plan_code,p.code),period,'RESERVE',p_event.max_entries);
end $$;
create function private.release(p_event uuid) returns void language plpgsql set search_path='' as $$
declare r public.usage_records;
begin
  select * into r from public.usage_records where event_id=p_event order by id desc limit 1;
  if r.kind='RESERVE' then
    perform 1 from public.subscriptions where business_id=r.business_id for update;
    insert into public.usage_records(business_id,event_id,plan_code,period_key,kind,entries)
      values(r.business_id,r.event_id,r.plan_code,r.period_key,'RELEASE',r.entries);
    update public.entitlements set event_id=null where event_id=p_event;
  end if;
end $$;

create function private.freeze_event_policy() returns trigger language plpgsql set search_path='' as $$
begin
  if old.status not in ('DRAFT','REJECTED','PENDING_REVIEW') and
    (to_jsonb(old)-'status'-'entry_count') is distinct from (to_jsonb(new)-'status'-'entry_count') then
    raise exception 'EVENT_POLICY_LOCKED';
  end if;
  return new;
end $$;
create trigger freeze_event_policy before update on public.events for each row execute function private.freeze_event_policy();
create function private.freeze_commitment() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'IMMUTABLE_ROW'; end if;
  if old.frozen_at is not null or new.frozen_at is null or new.list_hash is null or
    (to_jsonb(old)-'frozen_at'-'list_hash') is distinct from (to_jsonb(new)-'frozen_at'-'list_hash') then
    raise exception 'IMMUTABLE_ROW';
  end if;
  return new;
end $$;
create trigger commitment_append_only before update or delete on public.draw_commitments for each row execute function private.freeze_commitment();

create function public.transition_event(p_event uuid,p_to public.event_status,p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare e public.events; admin boolean:=public.is_admin(); manager boolean; system_actor boolean;
  allowed boolean:=false; ts timestamptz:=clock_timestamp(); seed bytea; round bigint; approved boolean;
begin
  select * into strict e from public.events where id=p_event for update;
  manager:=public.is_business_member(e.business_id,'MANAGER');
  system_actor:=coalesce(auth.role()='service_role' or (auth.uid() is null and session_user in ('postgres','supabase_admin')),false);
  select status='APPROVED' into approved from public.businesses where id=e.business_id;
  allowed:=case
    when e.status='DRAFT' and p_to='PENDING_REVIEW' then manager and approved and ts<e.start_at
    when e.status in ('PENDING_REVIEW','REJECTED') and p_to='DRAFT' then manager
    when e.status='PENDING_REVIEW' and p_to='REJECTED' then admin and coalesce(length(trim(p_reason)),0)>0
    when e.status='PENDING_REVIEW' and p_to='SCHEDULED' then admin and approved and ts<e.end_at
    when e.status='SCHEDULED' and p_to='ACTIVE' then system_actor and ts>=e.start_at and approved
    when e.status='ACTIVE' and p_to='CLOSED' then system_actor and (ts>=e.end_at or e.entry_count>=e.max_entries)
    when e.status='CLOSED' and p_to='DRAWING' then system_actor and exists(select 1 from public.draw_commitments c where c.event_id=e.id and c.frozen_at is not null and extract(epoch from ts)>=1692803367 + (c.beacon_round-1)*3)
    when e.status='DRAWING' and p_to='DRAWN' then system_actor and exists(select 1 from public.draw_results where event_id=e.id)
    when e.status='DRAWING' and p_to='DRAW_FAILED' then system_actor and coalesce(length(trim(p_reason)),0)>0
    when e.status='DRAW_FAILED' and p_to='DRAWING' then admin and exists(select 1 from public.draw_commitments c where c.event_id=e.id and c.frozen_at is not null and extract(epoch from ts)>=1692803367 + (c.beacon_round-1)*3)
    when e.status='DRAWN' and p_to='COMPLETED' then system_actor and not exists(
      select 1 from public.winner_claims w left join public.shipments s on s.claim_id=w.id
      where w.event_id=e.id and w.deadline_at is not null and
      (w.status in ('PENDING','PROMOTED') or (w.status='ACCEPTED' and s.status is distinct from 'DELIVERED')))
    when e.status in ('SCHEDULED','ACTIVE') and p_to='SUSPENDED' then admin and coalesce(length(trim(p_reason)),0)>0
    when e.status='SUSPENDED' and p_to='ACTIVE' then admin and approved and ts>=e.start_at and ts<e.end_at
    when e.status='SUSPENDED' and p_to='CANCELLED' then admin
    when e.status in ('DRAFT','PENDING_REVIEW','SCHEDULED') and p_to='CANCELLED' then manager and ts<e.start_at
    when e.status in ('ACTIVE','CLOSED') and p_to='CANCELLED' then admin and coalesce(length(trim(p_reason)),0)>0
    else false end;
  if not coalesce(allowed,false) then raise exception 'INVALID_TRANSITION'; end if;
  if p_to='PENDING_REVIEW' then perform private.reserve(e); end if;
  if (e.status='PENDING_REVIEW' and p_to in ('DRAFT','REJECTED')) or (p_to='CANCELLED' and ts<e.start_at) then
    perform private.release(e.id);
  end if;
  if p_to='SCHEDULED' then
    seed:=extensions.gen_random_bytes(32);
    round:=greatest(1,ceil((extract(epoch from e.end_at+interval '5 minutes')-1692803367)/3)::bigint+1);
    perform vault.create_secret(encode(seed,'hex'),'draw:'||e.id::text);
    insert into public.draw_commitments(event_id,commitment,beacon_round) values(e.id,encode(extensions.digest(seed,'sha256'),'hex'),round);
    insert into public.event_snapshots(event_id,payload)
      select e.id,to_jsonb(e)||jsonb_build_object(
        'blocked_numbers',coalesce((select jsonb_agg(number order by number) from public.event_blocked_numbers where event_id=e.id),'[]'),
        'product',(select to_jsonb(p) from public.products p where p.id=e.product_id),
        'brand',(select to_jsonb(b) from public.brands b where b.id=e.brand_id),
        'images',coalesce((select jsonb_agg(i.image_url order by i.position,i.id) from public.product_images i where i.product_id=e.product_id),'[]'));
    perform private.audit('EVENT_APPROVED',e.id);
  end if;
  update public.events set status=p_to where id=e.id;
  perform private.audit('EVENT_TRANSITION',e.id,jsonb_build_object('from',e.status,'to',p_to,'reason',nullif(left(p_reason,500),'')));
  if p_to='CANCELLED' then
    insert into public.notifications(user_id,title) select user_id,e.title||' 이벤트가 취소되었습니다.' from public.event_entries where event_id=e.id;
  end if;
end $$;

create function public.submit_entry(p_event uuid,p_number integer,p_user uuid,p_source text default null,p_medium text default null,p_campaign text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.events; receipt public.event_entries; ts timestamptz; suggestions jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,2));
  if not exists(select 1 from auth.users u join public.profiles p on p.id=u.id
    where u.id=p_user and u.email_confirmed_at is not null and p.age_verified_at is not null and p.deleted_at is null) then
    return '{"error":"ACCOUNT_REQUIRED"}'; end if;
  if not private.limit_write(p_user::text,'entry',8) then return '{"error":"RATE_LIMIT"}'; end if;
  select * into e from public.events where id=p_event for update;
  ts:=clock_timestamp();
  if e.id is null or not public.event_visible(e.id) or e.status not in ('SCHEDULED','ACTIVE') or ts<e.start_at or ts>=e.end_at then
    return '{"error":"CLOSED"}'; end if;
  if exists(select 1 from public.event_entries where event_id=e.id and user_id=p_user) then return '{"error":"ALREADY_ENTERED"}'; end if;
  if e.entry_count>=e.max_entries then return '{"error":"FULL"}'; end if;
  if p_number is null or p_number<1 or p_number>e.total_numbers or exists(select 1 from public.event_blocked_numbers where event_id=e.id and number=p_number) then
    return '{"error":"UNAVAILABLE"}'; end if;
  insert into public.event_entries(event_id,user_id,number) values(e.id,p_user,p_number)
    on conflict(event_id,number) do nothing returning * into receipt;
  if receipt.id is null then
    select coalesce(jsonb_agg(n order by abs(n-p_number),n),'[]') into suggestions from (
      select n from generate_series(1,e.total_numbers) n
      where not exists(select 1 from public.event_entries where event_id=e.id and number=n)
        and not exists(select 1 from public.event_blocked_numbers where event_id=e.id and number=n)
      order by abs(n-p_number),n limit 3
    ) near;
    return jsonb_build_object('error','NUMBER_TAKEN','suggestions',suggestions);
  end if;
  if not e.is_demo then
    insert into public.analytics_events(business_id,event_id,kind,source,medium,campaign)
      values(e.business_id,e.id,'ENTRY',left(p_source,80),left(p_medium,80),left(p_campaign,80));
  end if;
  return jsonb_build_object('public_id',receipt.public_id,'number',receipt.number,'created_at',receipt.created_at);
end $$;
create function private.entry_insert() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.events set entry_count=entry_count+1 where id=new.event_id;
  perform realtime.send(jsonb_build_object('number',new.number),'entry','event:'||new.event_id,true);
  return new;
end $$;
create trigger count_and_broadcast_entry after insert on public.event_entries for each row execute function private.entry_insert();
create function public.event_numbers(p_event uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select case when public.event_visible(p_event) then jsonb_build_object(
    'taken',coalesce((select jsonb_agg(number order by number) from public.event_entries where event_id=p_event),'[]'),
    'blocked',coalesce((select jsonb_agg(number order by number) from public.event_blocked_numbers where event_id=p_event),'[]'),
    'mine',(select number from public.event_entries where event_id=p_event and user_id=auth.uid())
  ) else null end
$$;

