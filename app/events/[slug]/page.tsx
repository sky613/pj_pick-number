import Link from 'next/link';
import Markdown from 'react-markdown';
import { notFound } from 'next/navigation';
import { eventBySlug,eventLabel,isOpen } from '@/lib/catalog';
import { dateTime,imageUrl,won } from '@/lib/format';
import { EventImages } from '@/components/event-images';
import { ReportNotice } from '@/components/fields';
import { reportEvent } from '@/lib/user-actions';
import { AnalyticsView } from '@/components/analytics-view';

export default async function EventDetail({params,searchParams}:{params:Promise<{slug:string}>;searchParams:Promise<{message?:string}>}) {
  const {slug}=await params;
  const details=await eventBySlug(slug);
  if (!details) notFound();
  const {event:e,client}=details;
  const [{data:commit},{message}]=await Promise.all([client.from('draw_commitments').select('commitment,beacon_round,list_hash').eq('event_id',e.id).maybeSingle(),searchParams]);
  return <>
    <AnalyticsView event={e.id}/><ReportNotice message={message}/>
    <div className="two-col detail"><div><EventImages name={e.catalog.product} images={e.catalog.images.map(p=>imageUrl(p)!).filter(Boolean)}/></div>
      <div className="panel"><small>{e.catalog.brand} · {e.category}{e.is_demo?' · 데모':''}</small><h1>{e.title}</h1><p>{e.catalog.product}</p>
        <strong>{eventLabel(e)} · {e.entry_count.toLocaleString()}명 응모</strong>
        <dl className="facts"><dt>경품가액</dt><dd>{won(e.prize_value_krw)}</dd><dt>정상가</dt><dd>{won(e.list_price_krw)}</dd>
        <dt>당첨 인원</dt><dd>{e.winner_count}명</dd><dt>참여 번호</dt><dd>1–{e.total_numbers.toLocaleString()}</dd>
        <dt>참여 조건</dt><dd>이메일 인증을 마친 계정당 1회</dd><dt>시작</dt><dd>{dateTime(e.start_at)}</dd>
        <dt>마감</dt><dd>{dateTime(e.end_at)}</dd><dt>발표 예정</dt><dd>{dateTime(e.announce_at)}</dd><dt>주최 기업</dt><dd>{e.catalog.business}</dd></dl>
      </div>
    </div>
    <section className="panel"><h2>이벤트 안내</h2><Markdown skipHtml allowedElements={['p','em','strong','ul','ol','li','blockquote','h2','h3','h4','hr','br','code']} unwrapDisallowed>{e.catalog.description}</Markdown>
      {e.shipping_info&&<><h3>배송 안내</h3><p className="plain-content">{e.shipping_info}</p></>}
      {e.prize_value_krw>50000&&<><h3>제세공과금</h3><p>제세공과금 부담 주체는 {e.tax_payer==='WINNER'?'당첨자':'주최 기업'}입니다. 원천징수에 필요한 정보는 주최 기업이 직접 요청할 수 있습니다. PICK NUMBER는 주민등록번호를 수집하지 않습니다.</p></>}
      <h3>개인정보 안내</h3><p>수령에 동의한 당첨자의 배송 정보는 주최 기업에 제공됩니다. <Link href="/privacy">개인정보 처리방침</Link></p>
      {e.event_terms&&<><h3>이벤트 약관</h3><p className="plain-content">{e.event_terms}</p></>}
    </section>
    {commit&&<section className="panel"><h2>추첨 커밋</h2><p><code>{commit.commitment}</code></p><p>drand quicknet 라운드 {commit.beacon_round}</p>
      {commit.list_hash&&<p>후보 목록 해시 <code>{commit.list_hash}</code></p>}<Link className="button ghost" href={'/events/'+slug+'/result'}>추첨 결과 및 검증</Link></section>}
    <details className="panel"><summary>이벤트 신고</summary><form action={reportEvent}><input type="hidden" name="event" value={e.id}/><input type="hidden" name="slug" value={e.slug}/><label>사유<textarea name="reason" minLength={3} maxLength={500} required/></label><button>신고 제출</button></form></details>
    {isOpen(e)&&<div className="sticky-action"><Link className="button" href={'/events/'+slug+'/entry'}>무료 응모</Link></div>}
  </>;
}

