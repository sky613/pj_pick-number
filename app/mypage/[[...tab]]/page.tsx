import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { signOut } from '@/lib/auth-actions';
import { respondClaim,updateMember } from '@/lib/user-actions';
import { dateTime,requestTime,statusLabels } from '@/lib/format';
import { Cards } from '@/components/catalog';
import { events } from '@/lib/catalog';
import { ReportNotice } from '@/components/fields';

const tabs=[['','내 정보'],['entries','내 응모'],['wins','내 당첨'],['favorites','찜한 이벤트']];
type Claim={id:string;title:string;business:string;status:string;is_alternate:boolean;deadline_at:string|null;slug:string;tracking_no?:string;carrier?:string;shipment_status?:string};
export default async function MyPage({params,searchParams}:{params:Promise<{tab?:string[]}>;searchParams:Promise<{message?:string}>}) {
  const {client,user}=await requireUser();
  const {tab:[tab='',...rest]=[]}=await params;
  if (rest.length||!tabs.some(([key])=>key===tab)) notFound();
  const {message}=await searchParams;
  const now=requestTime();
  let content:React.ReactNode;
  if (tab==='entries') {
    const {data:rows}=await client.rpc('my_entries');
    content=<section className="panel stack">{rows?.length?rows.map((row:{public_id:string;title:string;slug:string;number:number;created_at:string;status:string;visible:boolean})=>
      <article className="record" key={row.public_id}><strong>{row.visible?<Link href={'/events/'+row.slug}>{row.title}</Link>:row.title}</strong><span>{row.number}번 · {dateTime(row.created_at)}{row.status==='VOIDED'?' · 무효':''}</span><code>{row.public_id}</code></article>):<p>응모한 이벤트가 없습니다.</p>}</section>;
  } else if (tab==='wins') {
    const {data}=await client.rpc('my_claims');
    const claims=(data??[]) as Claim[];
    content=<section className="stack">{claims.length?claims.map(c=><article className="panel" key={c.id}>
      <h2><Link href={'/events/'+c.slug+'/result'}>{c.title}</Link></h2><p>{c.is_alternate&&!c.deadline_at?'예비 당첨 대기':statusLabels[c.status]}</p>
      {c.deadline_at&&<p>수령 기한 {dateTime(c.deadline_at)}</p>}
      {c.shipment_status&&<p>{statusLabels[c.shipment_status]} {c.carrier} {c.tracking_no}</p>}
      {c.deadline_at&&Date.parse(c.deadline_at)>now&&['PENDING','PROMOTED'].includes(c.status)&&<>
        <form action={respondClaim}><input type="hidden" name="claim" value={c.id}/><label>수령인<input name="recipient" autoComplete="name" maxLength={80} required/></label>
          <label>배송지<input name="address" autoComplete="street-address" minLength={5} maxLength={300} required/></label>
          <label>연락처<input name="phone" autoComplete="tel" type="tel" maxLength={25} required/></label>
          <label className="check"><input type="checkbox" name="consent" required/>배송 목적으로 {c.business}에 이름, 주소, 연락처를 제공하는 데 동의합니다.</label>
          <button name="response" value="accept">수령 확정</button></form>
        <details><summary>수령 포기</summary><form action={respondClaim}><input type="hidden" name="claim" value={c.id}/><button className="ghost" name="response" value="decline">수령 포기 확정</button></form></details>
      </>}
    </article>):<p className="panel">당첨 내역이 없습니다.</p>}</section>;
  } else if (tab==='favorites') {
    const result=await events();
    const {data:favorites}=await client.rpc('my_favorites');
    content=<Cards events={favorites??[]} favorites={result.favorites} empty="찜한 이벤트가 없습니다."/>;
  } else {
    const {data:profile}=await client.from('profiles').select('nickname,role').eq('id',user.id).maybeSingle();
    content=<><section className="panel"><h2>{profile?.nickname??'내 계정'}</h2><p>{user.email}</p><form action={signOut}><button className="ghost">로그아웃</button></form></section>
      <section className="panel"><h2>동의 관리</h2><form action={updateMember}><button className="ghost" name="operation" value="marketing">마케팅 수신 동의 철회</button></form></section>
      <details className="panel"><summary>회원 탈퇴</summary><p>탈퇴하면 마감 전 응모는 무효 처리되고 계정이 가명화됩니다. 처리가 시작되면 되돌릴 수 없습니다.</p>
        <form action={updateMember}><label>확인란에 ‘탈퇴’ 입력<input name="confirm" required pattern="탈퇴"/></label><button className="ghost" name="operation" value="delete">회원 탈퇴 확정</button></form></details></>;
  }
  return <><h1>마이페이지</h1><nav className="subnav" aria-label="마이페이지 메뉴">{tabs.map(([key,label])=>
    <Link key={key} href={'/mypage'+(key?'/'+key:'')} aria-current={key===tab?'page':undefined}>{label}</Link>)}</nav><ReportNotice message={message}/>{content}</>;
}

