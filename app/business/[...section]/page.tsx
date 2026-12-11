import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { businessMutation, registerBusiness } from '@/lib/business-actions';
import { requireUser } from '@/lib/supabase/server';
import { dateTime, requestTime, statusLabels, won } from '@/lib/format';
import { MutationFields, ReportNotice } from '@/components/fields';
import { EventWizard } from '@/components/wizard';
import { ShareTools } from '@/components/share-tools';

const tabs=[['dashboard','대시보드'],['events','이벤트'],['brands','브랜드'],['billing','요금제'],['settings','팀 설정']];
const local=(date:string)=>new Date(new Date(date).getTime()+9*3600000).toISOString().slice(0,16);
const uuid=z.uuid();

export default async function BusinessSection({params,searchParams}:{params:Promise<{section:string[]}>;searchParams:Promise<{message?:string;business?:string;edit?:string;invite?:string}>}) {
  const {client}=await requireUser();
  const {section:[page,id,sub,...rest]}=await params;
  const query=await searchParams;
  const now=requestTime();
  if (rest.length || (page!=='events' && id)) notFound();
  if (page==='onboarding') return <section className="panel form-page"><h1>기업 등록</h1><ReportNotice message={query.message}/>
    <form action={registerBusiness}><label>기업명<input name="name" minLength={2} maxLength={100} required/></label>
      <label>사업자등록번호<input name="number" pattern="[0-9]{10}" inputMode="numeric" placeholder="숫자 10자리" required/></label>
      <label>사업자등록증 (PDF 또는 이미지, 5 MB 이하)<input name="document" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required/></label>
      <button>검수 요청</button></form></section>;
  if (!tabs.some(([key])=>key===page)) notFound();
  const {data:businesses,error}=await client.from('businesses').select('id,name,status,is_demo').order('created_at');
  if (error) throw new Error('기업 목록을 불러오지 못했습니다.');
  const active=businesses?.find(b=>b.id===query.business) ?? businesses?.[0];
  const invitation=uuid.safeParse(query.invite);
  const invite=page==='settings' && invitation.success && <form action={businessMutation} className="panel"><MutationFields operation="accept_invitation" id={invitation.data}/><button>팀 초대 수락</button></form>;
  if (!active) return <>{invite}<ReportNotice message={query.message}/><div className="panel"><h1>등록된 기업이 없습니다</h1><Link className="button" href="/business/onboarding">기업 등록</Link></div></>;
  const {data:detail}=page==='events' && uuid.safeParse(id).success ? await client.from('events').select('*').eq('id',id).maybeSingle() : {data:null};
  if (page==='events' && id && id!=='new' && !detail) notFound();
  const business=detail ? businesses?.find(b=>b.id===detail.business_id) : active;
  if (!business) notFound();
  const scope='?business='+business.id;
  const eventPath='/business/events/'+id;
  const {data:manager}=await client.rpc('is_business_member',{p_business:business.id,p_role:'MANAGER'});
  const {data:owner}=await client.rpc('is_business_member',{p_business:business.id,p_role:'OWNER'});
  let body: React.ReactNode;

  if (page==='dashboard') {
    const {data:metrics}=await client.rpc('business_metrics',{p_business:business.id});
    body=<><h1>기업 대시보드</h1><div className="two-col"><section className="panel"><h2>이벤트</h2><p>{metrics?metrics.events+'개':'데이터 없음'}</p></section>
      <section className="panel"><h2>누적 방문</h2><p>{metrics?.views!=null?metrics.views+'회':'데이터 없음'}</p></section></div></>;
  } else if (page==='events' && id==='new' && !sub) {
    const {data:brands}=await client.from('brands').select('id,name').eq('business_id',business.id);
    const edit=uuid.safeParse(query.edit);
    const {data:event}=edit.success?await client.from('events').select('*').eq('id',edit.data).eq('business_id',business.id).eq('status','DRAFT').maybeSingle():{data:null};
    if (edit.success && !event) notFound();
    const {data:catalog}=event?await client.rpc('catalog_event',{p_event:event.id}):{data:null};
    const {data:blocked}=event?await client.from('event_blocked_numbers').select('number').eq('event_id',event.id):{data:null};
    body=<><h1>{event?'이벤트 수정':'이벤트 만들기'}</h1>{!manager?<p>이벤트를 작성하려면 MANAGER 권한이 필요합니다.</p>:!brands?.length?
      <section className="panel"><p>이벤트에 사용할 브랜드를 등록해 주세요.</p><Link className="button" href={'/business/brands'+scope}>브랜드 등록</Link></section>:
      <EventWizard business={business.id} brands={brands} initial={event?{...event,product:catalog?.product,description:catalog?.description,blocked_numbers:blocked?.map(n=>n.number).join(','),
        start_at:local(event.start_at),end_at:local(event.end_at),announce_at:local(event.announce_at)}:undefined}/>}</>;
  } else if (detail && sub==='analytics') {
    const [{data:rows},{data:totals}]=await Promise.all([
      client.from('analytics_daily').select('day,kind,source,medium,campaign,count').eq('event_id',detail.id).order('day',{ascending:false}).limit(500),
      client.rpc('event_analytics_totals',{p_event:detail.id})
    ]);
    const visits=Number(totals?.views??0);
    const entries=Number(totals?.entries??0);
    body=<><h1>이벤트 분석</h1><p>{visits?('전환율 '+(entries/visits*100).toFixed(1)+'%'):'전환율 데이터 없음'}</p><Link className="button ghost" href={'/api/analytics/'+detail.id+'/csv'}>CSV 다운로드</Link>
      <div className="panel scroll">{!rows?.length?<p>데이터 없음</p>:<table><caption>일별 집계 (최근 500행)</caption><thead><tr>{['날짜','구분','출처','매체','캠페인','횟수'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>
        {rows.map(r=><tr key={[r.day,r.kind,r.source,r.medium,r.campaign].join('|')}><td>{r.day}</td><td>{r.kind==='VIEW'?'방문':'응모'}</td><td>{r.source||'직접'}</td><td>{r.medium||'—'}</td><td>{r.campaign||'—'}</td><td>{r.count}</td></tr>)}</tbody></table>}</div></>;
  } else if (detail && sub==='winners') {
    const [{data:claims},{data:delivery}]=await Promise.all([
      client.from('winner_claims').select('id,rank,status,deadline_at').eq('event_id',detail.id).order('rank'),
      client.rpc('shipping_for_event',{p_event:detail.id})
    ]);
    body=<><h1>수령·배송 관리</h1><div className="panel stack">{claims?.length?claims.map(c=>{
      const s=delivery?.find((row:{claim_id:string})=>row.claim_id===c.id);
      return <section key={c.id}><h3>{c.rank}순위 · {statusLabels[c.status]}</h3>{c.deadline_at&&<p>수령 기한 {dateTime(c.deadline_at)}</p>}
        {s&&<><p>{s.recipient} {s.address} {s.phone}</p><p>{statusLabels[s.status]} {s.carrier} {s.tracking_no}</p>{manager&&s.status!=='DELIVERED'&&
          <form action={businessMutation} className="inline"><MutationFields operation="ship_claim" id={c.id}/><input name="event" type="hidden" value={detail.id}/>
            {s.status==='PREPARING'&&<><label>택배사<input name="carrier" required maxLength={80}/></label><label>송장 번호<input name="tracking" required maxLength={80}/></label></>}
            <button name="status" value={s.status==='SHIPPED'?'DELIVERED':'SHIPPED'}>{s.status==='SHIPPED'?'배송 완료':'송장 등록'}</button></form>}</>}</section>;
    }):<p>표시할 수령 내역이 없습니다.</p>}</div></>;
  } else if (detail && !sub) {
    const publicUrl=new URL('/events/'+detail.slug,process.env.NEXT_PUBLIC_SITE_URL??'http://localhost:3000').href;
    const qr=await QRCode.toDataURL(publicUrl,{margin:1,width:160});
    const transition=(to:string,label:string)=><form action={businessMutation}><MutationFields operation="transition_event" id={detail.id}/><button className="ghost" name="to" value={to}>{label}</button></form>;
    body=<><h1>{detail.title}</h1><p>{statusLabels[detail.status]} · {detail.entry_count} / {detail.max_entries}명 · {dateTime(detail.end_at)} 마감</p>
      <div className="inline panel"><Link className="button ghost" href={eventPath+'/analytics'}>분석</Link><Link className="button ghost" href={eventPath+'/winners'}>수령·배송</Link>
        {manager&&<>{detail.status==='DRAFT'&&<><Link className="button ghost" href={'/business/events/new'+scope+'&edit='+detail.id}>초안 수정</Link>{transition('PENDING_REVIEW','검수 요청')}</>}
          {['PENDING_REVIEW','REJECTED'].includes(detail.status)&&transition('DRAFT',detail.status==='REJECTED'?'재수정':'검수 철회')}
          {['DRAFT','PENDING_REVIEW','SCHEDULED'].includes(detail.status)&&Date.parse(detail.start_at)>now&&transition('CANCELLED','이벤트 취소')}
          {['CLOSED','DRAWN','COMPLETED','CANCELLED','DRAW_FAILED'].includes(detail.status)&&<form action={businessMutation}><MutationFields operation="clone_event" id={detail.id}/><button>이벤트 복제</button></form>}</>}
      </div>
      {manager&&['SCHEDULED','ACTIVE'].includes(detail.status)&&<form className="panel inline" action={businessMutation}><MutationFields operation="request_suspend" id={detail.id}/><label>중단 요청 사유<input name="reason" required maxLength={500}/></label><button>관리자에게 요청</button></form>}
      <ShareTools url={publicUrl} qr={qr}/></>;
  } else if (page==='events' && !id) {
    const {data:events}=await client.from('events').select('id,title,status,end_at,entry_count').eq('business_id',business.id).order('created_at',{ascending:false});
    body=<><div className="section-head"><h1>이벤트</h1>{manager&&<Link className="button" href={'/business/events/new'+scope}>이벤트 만들기</Link>}</div><div className="panel stack">
      {events?.length?events.map(e=><Link className="record" key={e.id} href={'/business/events/'+e.id}><strong>{e.title}</strong><span>{statusLabels[e.status]} · {dateTime(e.end_at)} · {e.entry_count}명</span></Link>):<p>등록한 이벤트가 없습니다.</p>}</div></>;
  } else if (page==='brands') {
    const {data:brands}=await client.from('brands').select('id,name,color').eq('business_id',business.id);
    body=<><h1>브랜드</h1><div className="panel">{brands?.length?brands.map(b=><p key={b.id}><span className="swatch" style={{background:b.color}}/> {b.name}</p>):<p>등록된 브랜드가 없습니다.</p>}</div>
      {manager&&<form action={businessMutation} className="panel"><MutationFields operation="set_brand" id={business.id}/><label>브랜드명<input name="name" required maxLength={100}/></label><label>브랜드 색상<input type="color" name="color" defaultValue="#6558f5"/></label><button>브랜드 추가</button></form>}</>;
  } else if (page==='billing') {
    const [{data:plans},{data:subscription},{data:entitlements},{data:usage},{data:payments}]=await Promise.all([
      client.from('plans').select('*').order('price_krw'),client.from('subscriptions').select('*').eq('business_id',business.id).maybeSingle(),
      client.from('entitlements').select('id').eq('business_id',business.id).is('event_id',null),
      client.from('usage_records').select('plan_code,period_key,kind,entries').eq('business_id',business.id).order('id'),
      client.from('business_payments').select('id,mode,amount,plan_code,created_at').eq('business_id',business.id).order('created_at',{ascending:false})
    ]);
    const current=plans?.find(p=>p.code===(subscription?.active_until&&Date.parse(subscription.active_until)<=now?'FREE':subscription?.plan_code));
    const period=current?.period==='LIFETIME'?'LIFETIME':local(new Date(now).toISOString()).slice(0,7);
    const used=usage?.filter(row=>row.period_key===period).reduce((acc,r)=>({events:acc.events+(r.kind==='RESERVE'?1:-1),entries:acc.entries+(r.kind==='RESERVE'?r.entries:-r.entries)}),{events:0,entries:0});
    body=<><h1>요금제 및 결제</h1><div className="panel"><p>현재 요금제 {current?.name??'—'} · 미사용 이용권 {entitlements?.length??0}개</p>
      {current&&<p>예약 가능 이벤트 {Math.max(0,current.max_events_per_period-(used?.events??0))}회 · 응모 용량 {current.max_entries_per_period===null?'제한 없음':Math.max(0,current.max_entries_per_period-(used?.entries??0))}</p>}</div>
      <div className="two-col">{plans?.map(p=><section className="panel" key={p.code}><h2>{p.name}</h2><p>{won(p.price_krw)} · 이벤트당 최대 {p.max_entries_per_event.toLocaleString()}명</p>
        {owner&&p.price_krw>0&&<form action={businessMutation}><MutationFields operation="test_checkout" id={business.id}/><input name="request_id" type="hidden" value={randomUUID()}/><button name="plan" value={p.code}>모의 결제</button></form>}</section>)}</div>
      <section className="panel"><h2>결제 내역</h2>{payments?.length?payments.map(p=><p key={p.id}>{p.mode} · {p.plan_code} · {won(p.amount)} · {dateTime(p.created_at)}</p>):<p>결제 내역이 없습니다.</p>}</section></>;
  } else if (page==='settings') {
    const [{data:members},{data:invitations}]=await Promise.all([
      client.from('business_members').select('user_id,role').eq('business_id',business.id),
      client.from('team_invitations').select('id,email,token,role,accepted_at').eq('business_id',business.id)
    ]);
    body=<><h1>팀 설정</h1>{invite}<div className="panel stack">{members?.map(m=><section key={m.user_id}><code>{m.user_id}</code><p>{m.role}</p>
      {owner&&m.role!=='OWNER'&&<form action={businessMutation} className="inline"><MutationFields operation="set_member_role" id={business.id}/><input type="hidden" name="user" value={m.user_id}/><label>팀 권한<select name="role" defaultValue={m.role}><option>MANAGER</option><option>VIEWER</option></select></label><button>권한 변경</button></form>}</section>)}</div>
      {owner&&<><form action={businessMutation} className="panel"><MutationFields operation="invite_member" id={business.id}/><label>초대할 이메일<input name="email" type="email" required/></label><label>권한<select name="role"><option>MANAGER</option><option>VIEWER</option></select></label><button>초대 링크 만들기</button></form>
      <section className="panel"><h2>초대 링크</h2>{invitations?.filter(i=>!i.accepted_at).map(i=><p key={i.id}>{i.email} · <Link href={'/business/settings?invite='+i.token}>초대 링크</Link></p>)}</section></>}</>;
  } else return notFound();

  return <><div className="section-head"><strong>{business.name} · {statusLabels[business.status]}{business.is_demo?' · 데모':''}</strong>
    {businesses && businesses.length>1&&<nav aria-label="기업 선택">{businesses.map(b=><Link key={b.id} href={'/business/dashboard?business='+b.id}>{b.name}</Link>)}</nav>}</div>
    <nav aria-label="기업 메뉴" className="subnav">{tabs.map(([key,label])=><Link key={key} href={'/business/'+key+scope} aria-current={key===page?'page':undefined}>{label}</Link>)}</nav>
    <ReportNotice message={query.message}/>{body}</>;
}

