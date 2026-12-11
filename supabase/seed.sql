-- Local sample records only. Set demo passwords through Supabase Studio if needed.
do $$
declare admin_id constant uuid:='10000000-0000-4000-8000-000000000001';
  owner_a constant uuid:='10000000-0000-4000-8000-000000000002';
  owner_b constant uuid:='10000000-0000-4000-8000-000000000003';
  business_a constant uuid:='20000000-0000-4000-8000-000000000001';
  business_b constant uuid:='20000000-0000-4000-8000-000000000002';
  brand_a constant uuid:='30000000-0000-4000-8000-000000000001';
  brand_b constant uuid:='30000000-0000-4000-8000-000000000002';
  event_a constant uuid:='40000000-0000-4000-8000-000000000001';
  event_b constant uuid:='40000000-0000-4000-8000-000000000002';
  product_a constant uuid:='50000000-0000-4000-8000-000000000001';
  product_b constant uuid:='50000000-0000-4000-8000-000000000002';
  entry_public constant uuid:='60000000-0000-4000-8000-000000000001';
  signup jsonb:='{"age_verified":true,"terms":true,"privacy":true}';
  preview_seed bytea:=extensions.gen_random_bytes(32);
  completed_seed bytea:=extensions.gen_random_bytes(32);
  completed_end timestamptz:=to_timestamp(1692803367)-interval '5 minutes';
  preview_end timestamptz:=now()+interval '9 days';
begin
  insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
  select '00000000-0000-0000-0000-000000000000',x.id,'authenticated','authenticated',x.email,now(),'{"provider":"email","providers":["email"]}',
    signup||jsonb_build_object('nickname',x.nickname),now(),now(),'','','',''
  from (values(admin_id,'admin@example.invalid','관리자'),(owner_a,'studio@example.invalid','민지'),(owner_b,'home@example.invalid','유진')) x(id,email,nickname);
  update public.profiles set is_demo=true,role=case when id=admin_id then 'ADMIN' else 'BUSINESS' end where id in (admin_id,owner_a,owner_b);

  insert into public.businesses(id,name,registration_number,status,is_demo)
    values(business_a,'오디오 스튜디오','0000000001','APPROVED',true),(business_b,'데일리 홈','0000000002','APPROVED',true);
  insert into public.business_members values(business_a,owner_a,'OWNER'),(business_b,owner_b,'OWNER');
  insert into public.subscriptions(business_id,plan_code) values(business_a,'FREE'),(business_b,'FREE');
  insert into public.brands(id,business_id,name,color)
    values(brand_a,business_a,'오디오 스튜디오','#6558F5'),(brand_b,business_b,'데일리 홈','#458169');
  insert into public.products(id,business_id,name,description)
    values(product_a,business_a,'무선 헤드폰','부드러운 이어 쿠션을 갖춘 무선 헤드폰입니다.'),
      (product_b,business_b,'데일리 홈기프트','일상에서 사용할 수 있는 생활용품 세트입니다.');
  insert into public.product_images(business_id,product_id,image_url) values(business_a,product_a,'/hero.webp');
  insert into public.events(id,slug,business_id,brand_id,product_id,title,category,status,total_numbers,max_entries,winner_count,alternate_count,claim_deadline_days,
    prize_value_krw,list_price_krw,tax_payer,start_at,end_at,announce_at,is_demo)
  values(event_a,'audio-studio-headphones',business_a,brand_a,product_a,'오디오 스튜디오 무선 헤드폰','디지털','ACTIVE',100,100,1,1,7,89000,89000,'BUSINESS',now()-interval '1 day',preview_end,preview_end+interval '1 day',true),
    (event_b,'daily-home-gift',business_b,brand_b,product_b,'데일리 홈기프트 세트','생활용품','COMPLETED',20,20,1,0,7,39000,39000,'BUSINESS',completed_end-interval '2 days',completed_end,completed_end+interval '1 day',true);
  perform vault.create_secret(encode(preview_seed,'hex'),'draw:'||event_a);
  insert into public.draw_commitments(event_id,commitment,beacon_round)
  values(event_a,encode(extensions.digest(preview_seed,'sha256'),'hex'),ceil((extract(epoch from preview_end+interval '5 min')-1692803367)/3)::bigint+1);
  insert into public.event_snapshots(event_id,payload) select id,to_jsonb(e) from public.events e where e.id in (event_a,event_b);
  insert into public.event_entries(public_id,event_id,user_id,number,created_at)
    values(gen_random_uuid(),event_a,owner_b,12,now()-interval '12 hours'),(entry_public,event_b,owner_a,8,completed_end-interval '1 hour');
  insert into public.draw_candidates values(event_b,entry_public,8,'민**');
  insert into public.draw_commitments(event_id,commitment,beacon_round,list_hash,frozen_at)
    values(event_b,encode(extensions.digest(completed_seed,'sha256'),'hex'),1,
      encode(extensions.digest(entry_public::text||':8','sha256'),'hex'),completed_end);
  insert into public.draw_results(event_id,seed,beacon_round,beacon,signature,ordered_ids,result_hash,drawn_at)
    values(event_b,encode(completed_seed,'hex'),1,'1466a6cd24e327188770752f6134001c64d6efcc590ccc26b721611ad96f165a',
      'b55e7cb2d5c613ee0b2e28d6750aabbb78c39dcc96bd9d38c2c2e12198df95571de8e8e402a0cc48871c7089a2b3af4b',
      array[entry_public],encode(extensions.digest(entry_public::text,'sha256'),'hex'),completed_end+interval '5 minutes');
  insert into public.winner_claims(event_id,business_id,entry_id,rank,is_alternate,deadline_at,status)
    select event_b,business_b,id,1,false,completed_end+interval '8 days','EXPIRED' from public.event_entries where public_id=entry_public;
end $$;

