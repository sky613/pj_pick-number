create function private.assert_worker() returns void language plpgsql set search_path='' as $$
begin if coalesce(auth.role(),'')<>'service_role' then raise exception 'FORBIDDEN'; end if; end $$;

create function private.freeze_candidates(p_event uuid) returns void language plpgsql set search_path='' as $$
declare e public.events; hashed text;
begin
  select * into strict e from public.events where id=p_event for update;
  if e.status<>'CLOSED' then return; end if;
  if exists(select 1 from public.draw_commitments where event_id=p_event and frozen_at is not null) then return; end if;
  insert into public.draw_candidates(event_id,public_id,number,nickname_mask)
    select p_event,a.public_id,a.number,left(p.nickname,1)||'**'
    from public.event_entries a join public.profiles p on p.id=a.user_id where a.event_id=p_event and a.status='VALID';
  select encode(extensions.digest(convert_to(coalesce(string_agg(public_id::text||':'||number,E'\n' order by public_id),''),'UTF8'),'sha256'),'hex')
    into hashed from public.draw_candidates where event_id=p_event;
  update public.draw_commitments set list_hash=hashed,frozen_at=now() where event_id=p_event;
  if not found then raise exception 'COMMITMENT_REQUIRED'; end if;
  insert into public.draw_audit_logs(action,target,payload) values('CANDIDATES_FROZEN',p_event,jsonb_build_object('list_hash',hashed));
end $$;
create function public.draw_queue() returns table(event_id uuid,beacon_round bigint) language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_worker();
  return query select e.id,c.beacon_round from public.events e join public.draw_commitments c on c.event_id=e.id
    where e.status in ('CLOSED','DRAWING') and c.frozen_at is not null
    and now()>=to_timestamp(1692803367+(c.beacon_round-1)*3)
    and not exists(select 1 from public.draw_results r where r.event_id=e.id)
    order by c.beacon_round limit 50;
end $$;
create function public.draw_input(p_event uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.events; c public.draw_commitments; seed text; candidates jsonb;
begin
  perform private.assert_worker();
  select * into strict e from public.events where id=p_event for update;
  if e.status='CLOSED' then perform public.transition_event(p_event,'DRAWING'); end if;
  if e.status not in ('CLOSED','DRAWING') or exists(select 1 from public.draw_results where event_id=p_event) then return null; end if;
  select * into strict c from public.draw_commitments where event_id=e.id and frozen_at is not null;
  if now()<to_timestamp(1692803367+(c.beacon_round-1)*3) then raise exception 'ROUND_NOT_READY'; end if;
  select decrypted_secret into strict seed from vault.decrypted_secrets where name='draw:'||p_event::text;
  select coalesce(jsonb_agg(jsonb_build_object('public_id',public_id,'number',number) order by public_id),'[]') into candidates
    from public.draw_candidates where event_id=p_event;
  return jsonb_build_object('seed',seed,'commitment',c.commitment,'round',c.beacon_round,'listHash',c.list_hash,
    'candidates',candidates,'winnerCount',e.winner_count,'alternateCount',e.alternate_count);
end $$;
create function public.publish_draw(p_event uuid,p_round bigint,p_beacon text,p_signature text,p_ids uuid[],p_hash text) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events; c public.draw_commitments; seed text; size integer;
begin
  perform private.assert_worker();
  select * into strict e from public.events where id=p_event for update;
  if exists(select 1 from public.draw_results where event_id=e.id) then return; end if;
  if e.status<>'DRAWING' then raise exception 'INVALID_STATUS'; end if;
  select * into strict c from public.draw_commitments where event_id=e.id and frozen_at is not null;
  select count(*) into size from public.draw_candidates where event_id=e.id;
  if c.beacon_round<>p_round or p_signature !~ '^[0-9a-f]{96}$' or p_beacon !~ '^[0-9a-f]{64}$' or
    encode(extensions.digest(decode(p_signature,'hex'),'sha256'),'hex')<>p_beacon or
    cardinality(p_ids)<>least(size,e.winner_count+e.alternate_count) or
    cardinality(p_ids)<>(select count(distinct id) from unnest(p_ids) id) or
    exists(select 1 from unnest(p_ids) id where not exists(select 1 from public.draw_candidates where event_id=e.id and public_id=id)) or
    encode(extensions.digest(convert_to(coalesce(array_to_string(p_ids,E'\n'),''),'UTF8'),'sha256'),'hex')<>p_hash then
    raise exception 'INVALID_RESULT';
  end if;
  select decrypted_secret into strict seed from vault.decrypted_secrets where name='draw:'||p_event::text;
  insert into public.draw_results(event_id,seed,beacon_round,beacon,signature,ordered_ids,result_hash)
    values(p_event,seed,p_round,p_beacon,p_signature,p_ids,p_hash);
  insert into public.winner_claims(event_id,business_id,entry_id,rank,is_alternate,deadline_at,status)
    select e.id,e.business_id,a.id,chosen.rank,chosen.rank>e.winner_count,
      case when chosen.rank<=e.winner_count then greatest(now(),e.announce_at)+make_interval(days=>e.claim_deadline_days) end,'PENDING'
    from unnest(p_ids) with ordinality chosen(public_id,rank) join public.event_entries a on a.public_id=chosen.public_id and a.event_id=e.id;
  insert into public.draw_audit_logs(action,target,payload) values('DRAW_PUBLISHED',e.id,jsonb_build_object('result_hash',p_hash,'round',p_round));
  perform public.transition_event(e.id,'DRAWN');
end $$;
create function public.fail_draw(p_event uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_worker();
  perform public.transition_event(p_event,'DRAW_FAILED','DRAW_INPUT_INVALID');
  insert into public.draw_audit_logs(action,target,payload) values('DRAW_FAILED',p_event,'{"reason":"DRAW_INPUT_INVALID"}');
end $$;

create function private.shipping_key() returns text language plpgsql set search_path='' as $$
declare v text;
begin
  select decrypted_secret into v from vault.decrypted_secrets where name='shipping_key';
  if coalesce(length(v),0)<32 then raise exception 'SHIPPING_KEY_REQUIRED'; end if;
  return v;
end $$;
create function private.promote_alternate(p_claim uuid) returns void language plpgsql set search_path='' as $$
declare c public.winner_claims; e public.events; alternate public.winner_claims; winner uuid;
begin
  select * into strict c from public.winner_claims where id=p_claim;
  select * into strict e from public.events where id=c.event_id for update;
  if c.status not in ('DECLINED','EXPIRED') or c.deadline_at is null or exists(select 1 from public.winner_claims where replaces_claim_id=c.id)
    then return; end if;
  loop
    select * into alternate from public.winner_claims where event_id=e.id and is_alternate and deadline_at is null and status='PENDING' order by rank limit 1 for update;
    if not found then return; end if;
    select p.id into winner from public.event_entries a join public.profiles p on p.id=a.user_id
      where a.id=alternate.entry_id and p.deleted_at is null;
    exit when winner is not null;
    update public.winner_claims set status='DECLINED' where id=alternate.id;
  end loop;
  update public.winner_claims set status='PROMOTED',deadline_at=now()+make_interval(days=>e.claim_deadline_days),replaces_claim_id=c.id where id=alternate.id;
  insert into public.notifications(user_id,title,href) values(winner,e.title||' 예비 당첨 순번이 승계되었습니다.','/mypage/wins');
end $$;
create function public.respond_claim(p_claim uuid,p_accept boolean,p_consent boolean,p_recipient text default null,p_address text default null,p_phone text default null)
returns void language plpgsql security definer set search_path='' as $$
declare c public.winner_claims; e public.events; key text;
begin
  select v.* into c from public.winner_claims v where id=p_claim and private.owns_entry(v.entry_id);
  if not found or not exists(select 1 from public.profiles where id=auth.uid() and deleted_at is null) then raise exception 'FORBIDDEN'; end if;
  select * into strict e from public.events where id=c.event_id for update;
  select * into strict c from public.winner_claims where id=p_claim for update;
  if e.announce_at>now() or c.deadline_at is null or c.deadline_at<=clock_timestamp() or c.status not in ('PENDING','PROMOTED') then raise exception 'INVALID_STATUS'; end if;
  if p_accept is true then
    if p_consent is distinct from true or coalesce(length(trim(p_recipient)),0) not between 1 and 80 or coalesce(length(trim(p_address)),0) not between 5 and 300 or p_phone is null or p_phone !~ '^[0-9+ -]{8,25}$' then raise exception 'INVALID_INPUT'; end if;
    key:=private.shipping_key();
    insert into public.user_consents(user_id,kind,version) values(auth.uid(),'SHIPPING',c.id::text);
    insert into public.shipments(claim_id,business_id,recipient,address,phone) values(c.id,c.business_id,
      extensions.pgp_sym_encrypt(trim(p_recipient),key,'cipher-algo=aes256'),extensions.pgp_sym_encrypt(trim(p_address),key,'cipher-algo=aes256'),extensions.pgp_sym_encrypt(trim(p_phone),key,'cipher-algo=aes256'));
    update public.winner_claims set status='ACCEPTED' where id=c.id;
  elsif p_accept is false then
    update public.winner_claims set status='DECLINED' where id=c.id;
    perform private.promote_alternate(c.id);
  else raise exception 'INVALID_INPUT';
  end if;
end $$;
create function public.shipping_for_event(p_event uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid; k text;
begin
  select business_id into b from public.events where id=p_event;
  if b is null or not (public.is_business_member(b) or public.is_admin()) then raise exception 'FORBIDDEN'; end if;
  if public.is_business_member(b,'MANAGER') and exists(select 1 from public.shipments s join public.winner_claims w on w.id=s.claim_id where w.event_id=p_event and s.status in ('PREPARING','SHIPPED')) then
    k:=private.shipping_key();
    perform private.audit('SHIPPING_DETAILS_READ',p_event);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('claim_id',s.claim_id,'status',s.status,'carrier',s.carrier,'tracking_no',s.tracking_no,
    'recipient',case when k is not null and s.status in ('PREPARING','SHIPPED') then extensions.pgp_sym_decrypt(s.recipient,k) end,
    'address',case when k is not null and s.status in ('PREPARING','SHIPPED') then extensions.pgp_sym_decrypt(s.address,k) end,
    'phone',case when k is not null and s.status in ('PREPARING','SHIPPED') then extensions.pgp_sym_decrypt(s.phone,k) end))
    from public.shipments s join public.winner_claims w on w.id=s.claim_id where w.event_id=p_event),'[]');
end $$;
create function public.ship_claim(p_claim uuid,p_status text,p_carrier text,p_tracking text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.shipments; v uuid;
begin
  select event_id into strict v from public.winner_claims where id=p_claim;
  perform 1 from public.events where id=v for update;
  select * into strict s from public.shipments where claim_id=p_claim for update;
  if not public.is_business_member(s.business_id,'MANAGER') then raise exception 'FORBIDDEN'; end if;
  if p_status='SHIPPED' and s.status='PREPARING' and length(trim(p_carrier)) between 1 and 80 and length(trim(p_tracking)) between 1 and 80 then
    update public.shipments set status=p_status,carrier=trim(p_carrier),tracking_no=trim(p_tracking) where claim_id=p_claim;
  elsif p_status='DELIVERED' and s.status='SHIPPED' then
    update public.shipments set status=p_status,delivered_at=now(),purge_after=now()+interval '90 days' where claim_id=p_claim;
  else raise exception 'INVALID_STATUS';
  end if;
  insert into public.notifications(user_id,title,href) select a.user_id,case when p_status='SHIPPED' then '경품 배송이 시작되었습니다.' else '경품 배송이 완료되었습니다.' end,'/mypage/wins'
    from public.winner_claims w join public.event_entries a on a.id=w.entry_id where w.id=p_claim;
end $$;

create function private.event_jobs() returns void language plpgsql security definer set search_path='' as $$
declare e public.events; c public.winner_claims; path text; secret text; notices integer;
begin
  for e in select ev.* from public.events ev join public.businesses b on b.id=ev.business_id
    where ev.status='SCHEDULED' and ev.start_at<=now() and b.status='APPROVED' for update of ev skip locked loop
    perform public.transition_event(e.id,'ACTIVE');
  end loop;
  for e in select * from public.events where status='ACTIVE' and (end_at<=now() or entry_count>=max_entries) for update skip locked loop
    perform public.transition_event(e.id,'CLOSED');
  end loop;
  for e in select ev.* from public.events ev join public.draw_commitments d on d.event_id=ev.id
    where ev.status='CLOSED' and d.frozen_at is null for update of ev skip locked loop
    perform private.freeze_candidates(e.id);
  end loop;
  for e in select ev.* from public.events ev join public.draw_commitments d on d.event_id=ev.id
    where ev.status='CLOSED' and d.frozen_at is not null and now()>=to_timestamp(1692803367+(d.beacon_round-1)*3) for update of ev skip locked loop
    perform public.transition_event(e.id,'DRAWING');
  end loop;
  for e in select ev.* from public.events ev join public.draw_commitments d on d.event_id=ev.id
    where ev.status='DRAWING' and now()>=to_timestamp(1692803367+(d.beacon_round-1)*3)+interval '6 hours'
      and not exists(select 1 from public.admin_logs a where a.target=ev.id and a.action='EVENT_TRANSITION' and a.payload->>'from'='DRAW_FAILED'
        and a.created_at>now()-interval '6 hours') for update of ev skip locked loop
    perform public.transition_event(e.id,'DRAW_FAILED','BEACON_TIMEOUT');
    insert into public.draw_audit_logs(action,target,payload) values('DRAW_FAILED',e.id,'{"reason":"BEACON_TIMEOUT"}');
  end loop;
  for e in select * from public.events where status='DRAWN' and announce_at<=now() for update skip locked loop
    insert into public.notifications(id,user_id,title,href)
      select w.id,a.user_id,e.title||' 당첨을 축하합니다.','/mypage/wins' from public.winner_claims w
      join public.event_entries a on a.id=w.entry_id join public.profiles p on p.id=a.user_id
      where w.event_id=e.id and not w.is_alternate and p.deleted_at is null on conflict(id) do nothing;
    get diagnostics notices = row_count;
    if notices>0 then
      insert into public.draw_audit_logs(action,target,payload) values('WINNER_IN_APP_NOTICE',e.id,jsonb_build_object('count',notices));
    end if;
    for c in update public.winner_claims set status='EXPIRED' where event_id=e.id and status in ('PENDING','PROMOTED') and deadline_at<=now() returning * loop
      perform private.promote_alternate(c.id);
    end loop;
    if not exists(select 1 from public.winner_claims w left join public.shipments s on s.claim_id=w.id where w.event_id=e.id and w.deadline_at is not null and
      (w.status in ('PENDING','PROMOTED') or (w.status='ACCEPTED' and s.status is distinct from 'DELIVERED'))) then
      perform public.transition_event(e.id,'COMPLETED');
    end if;
  end loop;
  if exists(select 1 from public.events ev join public.draw_commitments d on d.event_id=ev.id
    where ev.status in ('CLOSED','DRAWING') and d.frozen_at is not null and now()>=to_timestamp(1692803367+(d.beacon_round-1)*3)) then
    select decrypted_secret into path from vault.decrypted_secrets where name='draw_worker_url';
    select decrypted_secret into secret from vault.decrypted_secrets where name='draw_worker_token';
    if path is not null and secret is not null then perform net.http_post(url:=path,headers:=jsonb_build_object('Authorization','Bearer '||secret),timeout_milliseconds:=25000); end if;
  end if;
end $$;
select cron.schedule('pick-number-events','* * * * *','select private.event_jobs()');
revoke execute on function public.draw_queue(),public.draw_input(uuid),public.publish_draw(uuid,bigint,text,text,uuid[],text),public.fail_draw(uuid),
  public.respond_claim(uuid,boolean,boolean,text,text,text),public.shipping_for_event(uuid),public.ship_claim(uuid,text,text,text) from public,anon;
grant execute on function public.draw_queue(),public.draw_input(uuid),public.publish_draw(uuid,bigint,text,text,uuid[],text),public.fail_draw(uuid) to service_role;
grant execute on function public.respond_claim(uuid,boolean,boolean,text,text,text),public.shipping_for_event(uuid),public.ship_claim(uuid,text,text,text) to authenticated;
revoke execute on all functions in schema private from public,anon,authenticated;
grant execute on function private.owns_entry(uuid) to authenticated;

