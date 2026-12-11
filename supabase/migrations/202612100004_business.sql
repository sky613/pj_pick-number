create function public.register_business(p_name text,p_number text,p_document text) returns uuid
language plpgsql security definer set search_path='' as $$
declare business uuid; actor uuid:=auth.uid();
begin
  if actor is null or not exists(select 1 from auth.users u join public.profiles p on p.id=u.id
      where p.id=actor and p.deleted_at is null and u.email_confirmed_at is not null) then raise exception 'FORBIDDEN'; end if;
  if length(trim(p_name)) not between 2 and 100 or p_number !~ '^\d{10}$' or split_part(p_document,'/',1)<>actor::text or
     not exists(select 1 from storage.objects where bucket_id='business-documents' and name=p_document) then raise exception 'INVALID_INPUT'; end if;
  insert into public.businesses(name,registration_number) values(trim(p_name),p_number) returning id into business;
  insert into public.business_members values(business,actor,'OWNER');
  insert into public.business_verifications(business_id,document_path) values(business,p_document);
  insert into public.subscriptions(business_id,plan_code) values(business,'FREE');
  update public.profiles set role='BUSINESS' where id=actor and role='USER';
  perform private.audit('BUSINESS_REGISTERED',business);
  return business;
end $$;

create function public.review_business(p_business uuid,p_status text,p_reason text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status is null or p_status not in ('APPROVED','REJECTED','SUSPENDED') or (p_status<>'APPROVED' and coalesce(length(trim(p_reason)),0)=0) then raise exception 'INVALID_INPUT'; end if;
  update public.businesses set status=p_status where id=p_business;
  if not found then raise exception 'NOT_FOUND'; end if;
  update public.business_verifications set reason=left(p_reason,500),reviewed_at=now() where business_id=p_business;
  perform private.audit('BUSINESS_REVIEW',p_business,jsonb_build_object('status',p_status,'reason',left(p_reason,500)));
end $$;
create function public.give_entitlement(p_business uuid,p_plan text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists(select 1 from public.plans where code=p_plan and billing<>'FREE') then raise exception 'PLAN_REQUIRED'; end if;
  perform 1 from public.subscriptions where business_id=p_business for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  insert into public.entitlements(business_id,plan_code) values(p_business,p_plan);
  perform private.audit('ENTITLEMENT_GRANTED',p_business,jsonb_build_object('plan',p_plan));
end $$;
create function public.set_brand(p_business uuid,p_name text,p_color text) returns uuid language plpgsql security definer set search_path='' as $$
declare brand uuid; multi boolean;
begin
  if not public.is_business_member(p_business,'MANAGER') then raise exception 'FORBIDDEN'; end if;
  if length(trim(p_name)) not between 1 and 100 or p_color !~ '^#[a-fA-F0-9]{6}$' then raise exception 'INVALID_INPUT'; end if;
  perform 1 from public.subscriptions where business_id=p_business for update;
  select (p.features->>'multi_brand')::boolean into multi from public.subscriptions s join public.plans p on p.code=s.plan_code
    where s.business_id=p_business and (s.active_until is null or s.active_until>now());
  if not coalesce(multi,false) and exists(select 1 from public.brands where business_id=p_business) then raise exception 'PLAN_LIMIT'; end if;
  insert into public.brands(business_id,name,color) values(p_business,trim(p_name),p_color) returning id into brand;
  return brand;
end $$;
create function public.save_event(p_business uuid,p_data jsonb,p_event uuid default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare e public.events; product uuid; blocks integer[]; total integer:=(p_data->>'total_numbers')::integer;
  capacity integer; winners integer:=(p_data->>'winner_count')::integer; current_status public.event_status; image_paths text[];
begin
  if not public.is_business_member(p_business,'MANAGER') then raise exception 'FORBIDDEN'; end if;
  if not private.limit_write(auth.uid()::text,'save_event',10) then raise exception 'RATE_LIMIT'; end if;
  if exists(select 1 from public.prohibited_rules where enabled and position(lower(term) in lower(concat_ws(' ',p_data->>'title',p_data->>'product',p_data->>'description',p_data->>'shipping_info',p_data->>'event_terms')))>0)
    then raise exception 'PROHIBITED_TEXT'; end if;
  if coalesce(length(trim(p_data->>'title')),0) not between 2 and 100 or coalesce(length(trim(p_data->>'product')),0) not between 1 and 100 or
     coalesce(length(trim(p_data->>'description')),0) not between 1 and 10000 then raise exception 'INVALID_INPUT'; end if;
  if not exists(select 1 from public.brands where id=(p_data->>'brand_id')::uuid and business_id=p_business) then raise exception 'INVALID_BRAND'; end if;
  select coalesce(array_agg(distinct value::integer),'{}') into blocks from jsonb_array_elements_text(coalesce(p_data->'blocked_numbers','[]'));
  if exists(select 1 from unnest(blocks) n where n not between 1 and total) then raise exception 'INVALID_BLOCK'; end if;
  capacity:=total-cardinality(blocks);
  if not exists(select 1 from public.subscriptions s join public.plans q on q.code=case
      when s.active_until is null or s.active_until>(p_data->>'start_at')::timestamptz then s.plan_code else 'FREE' end
    where s.business_id=p_business and q.max_entries_per_event>=capacity)
    and not exists(select 1 from public.entitlements t join public.plans q on q.code=t.plan_code
      where t.business_id=p_business and t.event_id is null and q.max_entries_per_event>=capacity) then raise exception 'PLAN_LIMIT'; end if;
  if p_event is not null then
    select status,product_id into current_status,product from public.events where id=p_event and business_id=p_business for update;
    if not found or current_status<>'DRAFT' then raise exception 'INVALID_STATUS'; end if;
    update public.products set name=p_data->>'product',description=p_data->>'description' where id=product;
  else
    insert into public.products(business_id,name,description) values(p_business,p_data->>'product',p_data->>'description') returning id into product;
    p_event:=gen_random_uuid();
  end if;
  select coalesce(array_agg(path order by idx),'{}') into image_paths
    from jsonb_array_elements_text(coalesce(p_data->'image_paths','[]')) with ordinality t(path,idx);
  if cardinality(image_paths)>0 then
    if cardinality(image_paths)>4 or exists(select 1 from unnest(image_paths) i(path) where
      i.path is null or split_part(i.path,'/',1)<>p_business::text or not exists(select 1 from storage.objects where bucket_id='product-images' and name=i.path))
      then raise exception 'INVALID_IMAGE'; end if;
    delete from public.product_images where product_id=product;
    insert into public.product_images(business_id,product_id,image_url,position)
      select p_business,product,path,idx-1 from unnest(image_paths) with ordinality t(path,idx);
  end if;
  insert into public.events(id,slug,business_id,brand_id,product_id,title,category,total_numbers,max_entries,winner_count,alternate_count,claim_deadline_days,
    prize_value_krw,list_price_krw,tax_payer,shipping_info,event_terms,start_at,end_at,announce_at)
  values(p_event,p_event::text,p_business,(p_data->>'brand_id')::uuid,product,trim(p_data->>'title'),p_data->>'category',
    total,capacity,winners,coalesce((p_data->>'alternate_count')::integer,ceil(winners*0.5)::integer),coalesce((p_data->>'claim_deadline_days')::integer,7),
    (p_data->>'prize_value_krw')::integer,(p_data->>'list_price_krw')::integer,p_data->>'tax_payer',coalesce(p_data->>'shipping_info',''),coalesce(p_data->>'event_terms',''),
    (p_data->>'start_at')::timestamptz,(p_data->>'end_at')::timestamptz,(p_data->>'announce_at')::timestamptz)
  on conflict(id) do update set brand_id=excluded.brand_id,title=excluded.title,category=excluded.category,total_numbers=excluded.total_numbers,
    max_entries=excluded.max_entries,winner_count=excluded.winner_count,alternate_count=excluded.alternate_count,claim_deadline_days=excluded.claim_deadline_days,
    prize_value_krw=excluded.prize_value_krw,list_price_krw=excluded.list_price_krw,tax_payer=excluded.tax_payer,
    shipping_info=excluded.shipping_info,event_terms=excluded.event_terms,start_at=excluded.start_at,end_at=excluded.end_at,announce_at=excluded.announce_at
    returning * into e;
  delete from public.event_blocked_numbers where event_id=e.id;
  insert into public.event_blocked_numbers select e.id,n from unnest(blocks) n;
  return e.id;
end $$;

create function public.clone_event(p_event uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare e public.events; p public.products; result uuid; new_product uuid; delta interval;
begin
  select * into strict e from public.events where id=p_event;
  if not public.is_business_member(e.business_id,'MANAGER') or e.status not in ('CLOSED','DRAWN','COMPLETED','CANCELLED','DRAW_FAILED')
    then raise exception 'FORBIDDEN'; end if;
  select * into strict p from public.products where id=e.product_id;
  delta:=now()+interval '7 days'-e.start_at;
  result:=public.save_event(e.business_id,to_jsonb(e)||jsonb_build_object('product',p.name,'description',p.description,
    'start_at',e.start_at+delta,'end_at',e.end_at+delta,'announce_at',e.announce_at+delta,
    'blocked_numbers',coalesce((select jsonb_agg(number) from public.event_blocked_numbers where event_id=e.id),'[]')));
  select product_id into new_product from public.events where id=result;
  insert into public.product_images(business_id,product_id,image_url,position)
    select business_id,new_product,image_url,position from public.product_images where product_id=e.product_id;
  return result;
end $$;

create function public.invite_member(p_business uuid,p_email text,p_role public.member_role) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.is_business_member(p_business,'OWNER') or p_role='OWNER' then raise exception 'FORBIDDEN'; end if;
  if not exists(select 1 from public.subscriptions s join public.plans p on p.code=s.plan_code where s.business_id=p_business
    and (s.active_until is null or s.active_until>now()) and p.features->>'team'='true') then raise exception 'PLAN_LIMIT'; end if;
  if length(p_email)>254 or p_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'INVALID_INPUT'; end if;
  insert into public.team_invitations(business_id,email,role) values(p_business,lower(p_email),p_role) returning token into result;
  return result;
end $$;
create function public.accept_invitation(p_token uuid) returns void language plpgsql security definer set search_path='' as $$
declare i public.team_invitations;
begin
  select * into i from public.team_invitations where token=p_token and expires_at>now() and accepted_at is null for update;
  if i.id is null or not exists(select 1 from auth.users u join public.profiles p on p.id=u.id
    where u.id=auth.uid() and u.email_confirmed_at is not null and lower(u.email)=i.email and p.deleted_at is null) then raise exception 'FORBIDDEN'; end if;
  insert into public.business_members values(i.business_id,auth.uid(),i.role) on conflict do nothing;
  update public.team_invitations set accepted_at=now() where id=i.id;
  update public.profiles set role='BUSINESS' where id=auth.uid() and role='USER';
end $$;
create function public.set_member_role(p_business uuid,p_user uuid,p_role public.member_role) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_business_member(p_business,'OWNER') or p_role='OWNER' then raise exception 'FORBIDDEN'; end if;
  update public.business_members set role=p_role where business_id=p_business and user_id=p_user and role<>'OWNER';
end $$;

revoke execute on function public.register_business(text,text,text),public.review_business(uuid,text,text),public.give_entitlement(uuid,text),
  public.set_brand(uuid,text,text),public.save_event(uuid,jsonb,uuid),public.clone_event(uuid),public.invite_member(uuid,text,public.member_role),
  public.accept_invitation(uuid),public.set_member_role(uuid,uuid,public.member_role) from public,anon;
grant execute on function public.register_business(text,text,text),public.review_business(uuid,text,text),public.give_entitlement(uuid,text),
  public.set_brand(uuid,text,text),public.save_event(uuid,jsonb,uuid),public.clone_event(uuid),public.invite_member(uuid,text,public.member_role),
  public.accept_invitation(uuid),public.set_member_role(uuid,uuid,public.member_role) to authenticated;
drop policy business_docs_upload on storage.objects;
drop policy product_image_upload on storage.objects;

