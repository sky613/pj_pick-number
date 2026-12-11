create function public.admin_metrics() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
   'users',(select count(*) from public.profiles where not is_demo and deleted_at is null),
   'businesses',(select count(*) from public.businesses where not is_demo),
   'active',(select count(*) from public.events e where not e.is_demo and public.event_visible(e.id) and e.status in ('SCHEDULED','ACTIVE') and now()>=e.start_at and now()<e.end_at and e.entry_count<e.max_entries),
   'pending',(select count(*) from public.events where not is_demo and status='PENDING_REVIEW'),
   'paid',(select count(distinct p.business_id) from public.business_payments p join public.businesses b on b.id=p.business_id where not b.is_demo and p.status='SUCCEEDED' and p.mode='TEST' and p.amount>0),
   'test',(select coalesce(sum(p.amount),0) from public.business_payments p join public.businesses b on b.id=p.business_id where not b.is_demo and p.status='SUCCEEDED' and p.mode='TEST'),
   'live',0,
   'reports',(select count(*) from public.reports r join public.events e on e.id=r.event_id join public.profiles p on p.id=r.user_id where not e.is_demo and not p.is_demo and r.resolved_at is null));
end $$;
revoke execute on function public.admin_metrics() from public,anon;
grant execute on function public.admin_metrics() to authenticated;

create function public.business_metrics(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_business_member(p_business) and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'events',(select count(*) from public.events where business_id=p_business and not is_demo),
    'views',(select sum(count) from public.analytics_daily where business_id=p_business and kind='VIEW')
  );
end $$;

create function public.event_analytics_totals(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid;
begin
  select business_id into b from public.events where id=p_event;
  if b is null or not public.is_business_member(b) and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return (select jsonb_build_object('views',sum(count) filter(where kind='VIEW'),'entries',sum(count) filter(where kind='ENTRY'))
    from public.analytics_daily where event_id=p_event);
end $$;
revoke execute on function public.business_metrics(uuid),public.event_analytics_totals(uuid) from public,anon;
grant execute on function public.business_metrics(uuid),public.event_analytics_totals(uuid) to authenticated;

