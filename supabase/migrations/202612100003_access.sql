do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;
revoke all on all tables in schema public from anon,authenticated,public;
grant select on public.events,public.plans,public.draw_commitments,public.draw_results to anon,authenticated;
grant select on public.profiles,public.user_consents,public.businesses,public.business_members,public.business_verifications,
  public.brands,public.products,public.product_images,public.event_blocked_numbers,public.event_entries,public.event_favorites,
  public.event_snapshots,public.winner_claims,public.subscriptions,public.entitlements,public.usage_records,public.business_payments,
  public.notifications,public.analytics_daily,public.reports,public.prohibited_rules,public.team_invitations,public.admin_logs,public.draw_audit_logs to authenticated;
grant select(claim_id,business_id,carrier,tracking_no,status,delivered_at) on public.shipments to authenticated;
grant insert,delete on public.event_favorites to authenticated;
grant update(read_at) on public.notifications to authenticated;
create policy events_read on public.events for select using(public.event_visible(id) or public.is_business_member(business_id) or public.is_admin());
create policy profiles_read on public.profiles for select using(id=auth.uid() or public.is_admin());
create policy consents_read on public.user_consents for select using(user_id=auth.uid());
create policy businesses_read on public.businesses for select using(public.is_business_member(id) or public.is_admin());
create policy plans_read on public.plans for select using(true);
create policy entries_read on public.event_entries for select using(user_id=auth.uid());
create policy favorite_read on public.event_favorites for select using(user_id=auth.uid());
create policy favorite_add on public.event_favorites for insert with check(user_id=auth.uid() and public.event_visible(event_id));
create policy favorite_remove on public.event_favorites for delete using(user_id=auth.uid());
create policy notices_read on public.notifications for select using(user_id=auth.uid());
create policy notices_update on public.notifications for update using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy reports_read on public.reports for select using(public.is_admin() or user_id=auth.uid());
create policy admin_logs_read on public.admin_logs for select using(public.is_admin());
create policy draw_logs_read on public.draw_audit_logs for select using(public.is_admin());
create policy prohibited_read on public.prohibited_rules for select using(public.is_admin());
create policy snapshots_read on public.event_snapshots for select using(public.is_admin() or exists(select 1 from public.events e where e.id=event_id and public.is_business_member(e.business_id)));
create policy blocks_read on public.event_blocked_numbers for select using(public.is_admin() or exists(select 1 from public.events e where e.id=event_id and public.is_business_member(e.business_id)));
create policy commitments_read on public.draw_commitments for select using(public.event_visible(event_id) or public.is_admin());
create policy results_read on public.draw_results for select using(public.event_visible(event_id) and exists(select 1 from public.events e where e.id=event_id and e.announce_at<=now()) or public.is_admin());
create function private.owns_entry(p_entry uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.event_entries where id=p_entry and user_id=auth.uid())
$$;
grant usage on schema private to authenticated;
create policy claims_read on public.winner_claims for select using(
  public.is_admin() or (
    (private.owns_entry(entry_id) or public.is_business_member(business_id)) and
    exists(select 1 from public.events e where e.id=winner_claims.event_id and e.announce_at<=now())
  )
);
do $$
declare t text;
begin
  foreach t in array array['business_members','business_verifications','brands','products','product_images','subscriptions','entitlements','usage_records','business_payments','analytics_daily','shipments'] loop
    execute format('create policy managed_read on public.%I for select using (public.is_business_member(business_id) or public.is_admin())',t);
  end loop;
end $$;
create policy invitations_read on public.team_invitations for select using(public.is_business_member(business_id,'OWNER') or public.is_admin());

create function public.catalog_event(p_event uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('business',b.name,'brand',r.name,'color',r.color,'product',p.name,'description',p.description,
    'images',coalesce((select jsonb_agg(i.image_url order by i.position,i.id) from public.product_images i where i.product_id=p.id),'[]'))
  from public.events e join public.businesses b on b.id=e.business_id join public.brands r on r.id=e.brand_id join public.products p on p.id=e.product_id
  where e.id=p_event and (public.event_visible(e.id) or public.is_business_member(e.business_id) or public.is_admin())
$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
  ('business-documents','business-documents',false,5242880,array['application/pdf','image/webp']),
  ('product-images','product-images',true,5242880,array['image/webp']);
create policy business_docs_read on storage.objects for select to authenticated using(
  bucket_id='business-documents' and (public.is_admin() or (storage.foldername(name))[1]=auth.uid()::text)
);
create policy business_docs_upload on storage.objects for insert to authenticated with check(
  bucket_id='business-documents' and (storage.foldername(name))[1]=auth.uid()::text
);
create policy business_docs_cleanup on storage.objects for delete to authenticated using(
  bucket_id='business-documents' and (storage.foldername(name))[1]=auth.uid()::text
  and not exists(select 1 from public.business_verifications v where v.document_path=name)
);
create policy product_image_upload on storage.objects for insert to authenticated with check(
  bucket_id='product-images' and case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then
  public.is_business_member((storage.foldername(name))[1]::uuid,'MANAGER') else false end
);
create policy event_broadcast_read on realtime.messages for select to anon,authenticated using(
  extension='broadcast' and case when realtime.topic() ~ '^event:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  then public.event_visible(substring(realtime.topic() from 7)::uuid) else false end
);

revoke execute on all functions in schema public from public,anon,authenticated;
grant execute on function public.is_admin(),public.is_business_member(uuid,public.member_role),public.event_visible(uuid),
  public.catalog_event(uuid),public.event_numbers(uuid) to anon,authenticated;
grant execute on function public.transition_event(uuid,public.event_status,text),public.verify_audit_log() to authenticated;
grant execute on function public.transition_event(uuid,public.event_status,text),public.submit_entry(uuid,integer,uuid,text,text,text) to service_role;

