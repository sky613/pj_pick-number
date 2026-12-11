import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireAdmin } from '@/lib/supabase/server';
import { adminMutation } from '@/lib/business-actions';
import { dateTime,statusLabels,won } from '@/lib/format';
import { MutationFields,ReportNotice } from '@/components/fields';

const menus=[['','현황'],['businesses','기업'],['events','이벤트'],['users','사용자'],['payments','결제'],['reports','신고'],['audit-logs','감사 로그'],['settings','설정']];
const eventSteps:Record<string,[string,string][]>={PENDING_REVIEW:[['SCHEDULED','승인'],['REJECTED','반려']],SCHEDULED:[['SUSPENDED','중지']],ACTIVE:[['SUSPENDED','중지'],['CANCELLED','취소']],
  CLOSED:[['CANCELLED','취소']],SUSPENDED:[['ACTIVE','재개'],['CANCELLED','취소']],DRAW_FAILED:[['DRAWING','추첨 재시도']]};
type Shipping={claim_id:string;status:string;carrier?:string;tracking_no?:string};

export default async function AdminPage({params,searchParams}:{params:Promise<{section?:string[]}>;searchParams:Promise<{message?:string;shipping?:string}>}) {
  const {client}=await requireAdmin();
  const {section:[page='',...rest]=[]}=await params;
  const query=await searchParams;
  if (rest.length||!menus.some(([key])=>key===page)) notFound();
  let content:React.ReactNode;
  if (!page) {
    const {data}=await client.rpc('admin_metrics');
    const labels:Record<string,string>={users:'사용자',businesses:'기업',active:'진행 중',pending:'이벤트 검수 대기',paid:'유료 기업 (TEST)',test:'이용료 매출 (TEST)',live:'이용료 매출 (LIVE)',reports:'미처리 신고'};
    content=<div className="two-col">{Object.entries(labels).map(([key,label])=><section className="panel" key={key}><h2>{label}</h2><strong>{data?['test','live'].includes(key)?won(data[key]):Number(data[key]).toLocaleString():'데이터 없음'}</strong></section>)}</div>;
  } else if (page==='businesses') {
    const {data:rows}=await client.from('businesses').select('id,name,registration_number,status,is_demo').order('created_at',{ascending:false}).limit(100);
    content=<div className="stack">{rows?.map(row=><section className="panel" key={row.id}><h2>{row.name}</h2><p>{statusLabels[row.status]} · {row.registration_number}{row.is_demo?' · 데모':''}</p>
      <form action={adminMutation}><MutationFields operation="document" id={row.id}/><button className="ghost">사업자등록증 다운로드</button></form>
      <form action={adminMutation} className="inline"><MutationFields operation="review_business" id={row.id}/><label>검수 사유<input name="reason" maxLength={500}/></label>
        <button name="to" value="APPROVED">승인</button><button className="ghost" name="to" value="REJECTED">반려</button><button className="ghost" name="to" value="SUSPENDED">정지</button></form>
      <form action={adminMutation} className="inline"><MutationFields operation="give_entitlement" id={row.id}/><label>이용권<select name="to"><option>SINGLE</option><option>BUSINESS</option><option>AGENCY</option></select></label><button>수동 지급</button></form>
    </section>)}</div>;
  } else if (page==='events') {
    const [{data:rows},{data:logs},{data:shipping}]=await Promise.all([
      client.from('events').select('id,title,slug,status,end_at,entry_count,is_demo').order('created_at',{ascending:false}).limit(100),
      client.from('draw_audit_logs').select('id,target,action,created_at').order('created_at',{ascending:false}).limit(20),
      query.shipping&&/^[a-f0-9-]{36}$/.test(query.shipping)?client.rpc('shipping_for_event',{p_event:query.shipping}):Promise.resolve({data:null})
    ]);
    content=<><div className="stack">{rows?.map(row=><section className="panel" key={row.id}><h2>{row.title}</h2>
      <p>{statusLabels[row.status]} · {dateTime(row.end_at)} · {row.entry_count}명{row.is_demo?' · 데모':''}</p>
      {!!eventSteps[row.status]?.length&&<form action={adminMutation} className="inline"><MutationFields operation="transition_event" id={row.id}/>
        <label>관리자 사유<input name="reason" maxLength={500}/></label>{eventSteps[row.status].map(([value,label])=><button key={value} name="to" value={value}>{label}</button>)}</form>}
      {['DRAWN','COMPLETED'].includes(row.status)&&<div className="inline"><Link className="button ghost" href={'/events/'+row.slug+'/result'}>공개 결과</Link><Link className="button ghost" href={'/admin/events?shipping='+row.id}>배송 조회</Link></div>}
      {query.shipping===row.id&&<section><h3>배송 현황</h3>{shipping?.length?(shipping as Shipping[]).map(s=><p key={s.claim_id}>{statusLabels[s.status]} {s.carrier} {s.tracking_no}</p>):<p>배송 내역이 없습니다.</p>}</section>}
    </section>)}</div><section className="panel"><h2>최근 추첨 기록</h2>{logs?.length?logs.map(row=><p key={row.id}>{dateTime(row.created_at)} · {row.action} · <code>{row.target}</code></p>):<p>기록이 없습니다.</p>}</section></>;
  } else if (page==='users') {
    const {data:rows}=await client.from('profiles').select('id,nickname,role,deleted_at,is_demo').order('nickname').limit(100);
    content=<div className="panel stack">{rows?.map(row=><article className="record" key={row.id}><strong>{row.nickname}</strong><span>{row.role}{row.deleted_at?' · 탈퇴':''}{row.is_demo?' · 데모':''}</span><code>{row.id}</code></article>)}</div>;
  } else if (page==='payments') {
    const {data:rows}=await client.from('business_payments').select('id,business_id,mode,status,plan_code,amount,created_at').order('created_at',{ascending:false}).limit(100);
    content=<section className="panel scroll">{rows?.length?<table><thead><tr><th>모드</th><th>요금제</th><th>금액</th><th>상태</th><th>시각</th></tr></thead><tbody>
      {rows.map(r=><tr key={r.id}><td>{r.mode}</td><td>{r.plan_code}</td><td>{won(r.amount)}</td><td>{r.status}</td><td>{dateTime(r.created_at)}</td></tr>)}</tbody></table>:<p>결제 내역이 없습니다.</p>}</section>;
  } else if (page==='reports') {
    const {data:rows}=await client.from('reports').select('id,event_id,reason,resolved_at,created_at').order('created_at',{ascending:false}).limit(100);
    content=<section className="panel stack">{rows?.length?rows.map(r=><article className="record" key={r.id}><strong>{r.reason}</strong><span>{dateTime(r.created_at)} · {r.resolved_at?'해결':'미해결'}</span><code>{r.event_id}</code>
      {!r.resolved_at&&<form action={adminMutation}><MutationFields operation="resolve_report" id={r.id}/><button>해결 표시</button></form>}</article>):<p>신고 내역이 없습니다.</p>}</section>;
  } else if (page==='audit-logs') {
    const [{data:admin},{data:draw}]=await Promise.all([client.from('admin_logs').select('id,action,target,row_hash,payload,created_at').order('id',{ascending:false}).limit(100),client.from('draw_audit_logs').select('id,action,target,row_hash,payload,created_at').order('id',{ascending:false}).limit(100)]);
    content=<><form action={adminMutation} className="panel"><MutationFields operation="verify"/><button>해시 체인 검증</button></form>
      {([['관리자 로그',admin],['추첨 로그',draw]] as const).map(([label,rows])=><section className="panel stack" key={label}><h2>{label}</h2>{rows?.map(r=><article className="record" key={r.id}>
        <strong>{r.action}</strong><span>{dateTime(r.created_at)} · {r.target}</span><code>{r.row_hash}</code>{r.payload?.reason&&<p>{r.payload.reason}</p>}</article>)}</section>)}</>;
  } else {
    const [{data:plans},{data:rules}]=await Promise.all([client.from('plans').select('*').order('price_krw'),client.from('prohibited_rules').select('*').order('term')]);
    content=<><section className="two-col">{plans?.map(p=><form action={adminMutation} className="panel" key={p.code}>
      <MutationFields operation="plan"/><input type="hidden" name="plan" value={p.code}/><h2>{p.name}</h2><label>가격 (원)<input type="number" min={0} name="price" defaultValue={p.price_krw} required/></label>
      <label>기간당 이벤트 수<input type="number" min={1} name="events" defaultValue={p.max_events_per_period} required/></label><label>이벤트당 응모 수<input type="number" min={1} name="entries" defaultValue={p.max_entries_per_event} required/></label>
      <label>기간당 응모 수 (빈칸은 제한 없음)<input type="number" min={1} name="period" defaultValue={p.max_entries_per_period??''}/></label><button>저장</button></form>)}</section>
      <section className="panel"><h2>제한 문구</h2>{rules?.map(r=><form action={adminMutation} className="inline" key={r.term}><MutationFields operation="rule"/><input type="hidden" name="term" value={r.term}/><label className="check"><input type="checkbox" name="enabled" defaultChecked={r.enabled}/>{r.term}</label><button className="ghost">저장</button></form>)}
        <form action={adminMutation} className="inline"><MutationFields operation="rule"/><label>문구<input name="term" required maxLength={60}/></label><input type="hidden" name="enabled" value="true"/><button>문구 추가</button></form></section></>;
  }
  return <><h1>{page?menus.find(([key])=>key===page)?.[1]:'관리자 현황'}</h1><nav aria-label="관리자 메뉴" className="subnav">
    {menus.map(([key,label])=><Link key={key} href={'/admin'+(key?'/'+key:'')} aria-current={page===key?'page':undefined}>{label}</Link>)}</nav>
    <ReportNotice message={query.message}/>{content}</>;
}

