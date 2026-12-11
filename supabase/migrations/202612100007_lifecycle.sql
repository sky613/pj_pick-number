create function public.public_draw_proof(p_event uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('seed',r.seed,'beacon',r.beacon,'signature',r.signature,'round',r.beacon_round,'commitment',d.commitment,'listHash',d.list_hash,
      'winnerCount',e.winner_count,'alternateCount',e.alternate_count,'orderedIds',r.ordered_ids,'resultHash',r.result_hash,'drawnAt',r.drawn_at,
      'candidates',coalesce((select jsonb_agg(jsonb_build_object('public_id',c.public_id,'number',c.number) order by c.public_id) from public.draw_candidates c where c.event_id=e.id),'[]'),
      'winnerRows',coalesce((select jsonb_agg(jsonb_build_object('number',c.number,'nickname',c.nickname_mask) order by selected.rank)
        from unnest(r.ordered_ids) with ordinality selected(id,rank) join public.draw_candidates c on c.event_id=e.id and c.public_id=selected.id
        where selected.rank<=e.winner_count),'[]'))
  from public.events e join public.draw_results r on r.event_id=e.id join public.draw_commitments d on d.event_id=e.id
  where public.event_visible(e.id) and e.id=p_event and announce_at<=now()
$$;

create function public.my_entries() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('public_id',a.public_id,'number',a.number,'status',a.status,'title',e.title,
    'slug',e.slug,'created_at',a.created_at,'visible',public.event_visible(e.id)) order by a.created_at desc),'[]')
  from public.event_entries a join public.events e on e.id=a.event_id where a.user_id=auth.uid()
$$;
create function public.my_claims() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',e.title,'business',b.name,'slug',e.slug,'status',c.status,'is_alternate',c.is_alternate,
    'deadline_at',c.deadline_at,'tracking_no',s.tracking_no,'carrier',s.carrier,'shipment_status',s.status) order by c.deadline_at desc nulls last),'[]')
  from public.winner_claims c join public.event_entries a on a.id=c.entry_id join public.events e on e.id=c.event_id
    join public.businesses b on b.id=e.business_id left join public.shipments s on s.claim_id=c.id
  where a.user_id=auth.uid() and e.announce_at<=now()
$$;
create function public.my_favorites() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(e)||jsonb_build_object('catalog',public.catalog_event(e.id)) order by e.created_at desc),'[]')
  from public.event_favorites f join public.events e on e.id=f.event_id where f.user_id=auth.uid() and public.event_visible(e.id)
$$;
create function public.toggle_favorite(p_event uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.event_visible(p_event) or not exists(select 1 from public.profiles where id=auth.uid() and deleted_at is null) then raise exception 'FORBIDDEN'; end if;
  if not private.limit_write(auth.uid()::text,'favorite',30) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_event::text,1));
  delete from public.event_favorites where user_id=auth.uid() and event_id=p_event;
  if not found then insert into public.event_favorites values(p_event,auth.uid()); end if;
end $$;
revoke insert,delete on public.event_favorites from authenticated;

create function public.report_event(p_event uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.event_visible(p_event) or not exists(select 1 from public.profiles where id=auth.uid() and deleted_at is null)
    or coalesce(length(trim(p_reason)),0) not between 3 and 500 then raise exception 'INVALID_INPUT'; end if;
  if not private.limit_write(auth.uid()::text,'report',4) then return; end if;
  insert into public.reports(user_id,event_id,reason) values(auth.uid(),p_event,trim(p_reason));
end $$;
create function public.resolve_report(p_report uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.reports set resolved_at=now() where id=p_report and resolved_at is null;
  if found then perform private.audit('REPORT_RESOLVED',p_report); end if;
end $$;
create function public.request_suspend(p_event uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare b uuid;
begin
  select business_id into b from public.events where id=p_event and status in ('ACTIVE','SCHEDULED');
  if not coalesce(public.is_business_member(b,'MANAGER'),false) or coalesce(length(trim(p_reason)),0) not between 1 and 500 then raise exception 'FORBIDDEN'; end if;
  perform private.audit('EVENT_SUSPENSION_REQUESTED',p_event,jsonb_build_object('reason',p_reason));
  insert into public.notifications(user_id,title,href) select id,'기업에서 이벤트 중단을 요청했습니다.','/admin/events'
    from public.profiles where role='ADMIN' and deleted_at is null;
end $$;
create function public.withdraw_marketing() returns void language sql security definer set search_path='' as $$
  update public.user_consents set withdrawn_at=now() where user_id=auth.uid() and kind='MARKETING' and withdrawn_at is null
$$;
create function public.deactivate_account() returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v record;
begin
  if actor is null or exists(select 1 from public.profiles where id=actor and role='ADMIN') then raise exception 'FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,2));
  for v in select e.id from public.events e join public.event_entries a on a.event_id=e.id where a.user_id=actor order by e.id for update of e loop
    update public.event_entries set status='VOIDED',voided_reason='ACCOUNT_DEACTIVATED' where event_id=v.id and user_id=actor and status='VALID'
      and exists(select 1 from public.events where id=v.id and clock_timestamp()<end_at and status in ('SCHEDULED','ACTIVE','SUSPENDED') and entry_count<max_entries);
  end loop;
  update public.profiles set deleted_at=now(),nickname='탈퇴 회원' where id=actor and deleted_at is null;
  perform public.withdraw_marketing();
  delete from public.event_favorites where user_id=actor;
  delete from public.business_members where user_id=actor;
  delete from auth.identities where user_id=actor;
  delete from auth.sessions where user_id=actor;
  update auth.users set email=actor::text||'@deleted.invalid',encrypted_password=null,phone=null,
    raw_user_meta_data='{}',banned_until='infinity',deleted_at=now(),email_change='',phone_change='' where id=actor;
end $$;

alter table public.business_payments add column request_id uuid unique;
create function public.test_checkout(p_business uuid,p_plan text,p_request uuid) returns void language plpgsql security definer set search_path='' as $$
declare p public.plans; b public.businesses; payment uuid;
begin
  if not public.is_business_member(p_business,'OWNER') or p_request is null then raise exception 'FORBIDDEN'; end if;
  select * into strict b from public.businesses where id=p_business and status='APPROVED';
  select * into strict p from public.plans where code=p_plan and billing in ('MONTHLY','PER_EVENT');
  perform 1 from public.subscriptions where business_id=p_business for update;
  insert into public.business_payments(business_id,plan_code,amount,mode,request_id) values(p_business,p.code,p.price_krw,'TEST',p_request)
    on conflict(request_id) do nothing returning id into payment;
  if payment is null then return; end if;
  if p.billing='PER_EVENT' then
    insert into public.entitlements(business_id,plan_code) values(p_business,p.code);
  else
    update public.subscriptions set active_until=case when plan_code=p.code then greatest(now(),active_until)+interval '1 month' else now()+interval '1 month' end,plan_code=p.code where business_id=p_business;
  end if;
  perform private.audit('TEST_PAYMENT',payment,jsonb_build_object('plan',p.code,'amount',p.price_krw));
end $$;
create function public.update_plan(p_plan text,p_price integer,p_events integer,p_entries integer,p_period integer)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() or (p_plan='FREE' and p_price<>0) then raise exception 'FORBIDDEN'; end if;
  update public.plans set price_krw=p_price,max_events_per_period=p_events,max_entries_per_event=p_entries,max_entries_per_period=p_period where code=p_plan;
  perform private.audit('PLAN_UPDATED',null,jsonb_build_object('code',p_plan,'price',p_price,'events',p_events,'entries',p_entries,'period',p_period));
end $$;
create function public.update_rule(p_term text,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() or length(trim(p_term)) not between 1 and 60 then raise exception 'FORBIDDEN'; end if;
  insert into public.prohibited_rules(term,enabled) values(lower(trim(p_term)),p_enabled) on conflict(term) do update set enabled=excluded.enabled;
  perform private.audit('RULE_UPDATED',null,jsonb_build_object('term',lower(trim(p_term)),'enabled',p_enabled));
end $$;

alter table public.analytics_events add column aggregated boolean not null default false;
create function public.record_event_view(p_event uuid,p_visitor text,p_source text,p_medium text,p_campaign text) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events;
begin
  perform private.assert_worker();
  if not public.event_visible(p_event) or p_visitor is null or p_visitor !~ '^[0-9a-f]{64}$' then return; end if;
  select * into e from public.events where id=p_event and not is_demo;
  if e.id is null or not private.limit_write(p_visitor,'view',60) then return; end if;
  insert into public.analytics_events(business_id,event_id,kind,visitor_hash,source,medium,campaign)
    values(e.business_id,e.id,'VIEW',p_visitor,left(p_source,80),left(p_medium,80),left(p_campaign,80));
end $$;

create function private.maintenance() returns void language plpgsql security definer set search_path='' as $$
begin
  with queued as (update public.analytics_events set aggregated=true where not aggregated returning *)
  insert into public.analytics_daily(business_id,event_id,day,kind,source,medium,campaign,count)
    select q.business_id,q.event_id,(q.created_at at time zone 'Asia/Seoul')::date,q.kind,coalesce(q.source,''),coalesce(q.medium,''),coalesce(q.campaign,''),count(*)
      from queued q join public.events e on e.id=q.event_id and not e.is_demo
      group by 1,2,3,4,5,6,7
    on conflict(event_id,day,kind,source,medium,campaign) do update set count=public.analytics_daily.count+excluded.count;
  delete from public.analytics_events where aggregated and created_at<=now()-interval '90 days';
  delete from public.rate_limit_buckets where bucket<now()-interval '1 day';
  update public.shipments set recipient=null,address=null,phone=null,tracking_no=null,purge_after=null where purge_after<=now();
end $$;
select cron.schedule('pick-number-maintenance','*/10 * * * *','select private.maintenance()');
revoke execute on function public.public_draw_proof(uuid),public.my_entries(),public.my_claims(),public.my_favorites(),public.toggle_favorite(uuid),
  public.report_event(uuid,text),public.resolve_report(uuid),public.request_suspend(uuid,text),public.withdraw_marketing(),public.deactivate_account(),
  public.test_checkout(uuid,text,uuid),public.update_plan(text,integer,integer,integer,integer),public.update_rule(text,boolean),
  public.record_event_view(uuid,text,text,text,text),private.maintenance() from public,anon;
grant execute on function public.public_draw_proof(uuid) to anon,authenticated;
grant execute on function public.my_entries(),public.my_claims(),public.my_favorites(),public.toggle_favorite(uuid),public.report_event(uuid,text),
  public.resolve_report(uuid),public.request_suspend(uuid,text),public.withdraw_marketing(),public.deactivate_account(),public.test_checkout(uuid,text,uuid),
  public.update_plan(text,integer,integer,integer,integer),public.update_rule(text,boolean) to authenticated;
grant execute on function public.record_event_view(uuid,text,text,text,text) to service_role;

