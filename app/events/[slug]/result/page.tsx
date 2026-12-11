import Link from 'next/link';
import { notFound } from 'next/navigation';
import { eventBySlug } from '@/lib/catalog';
import { dateTime } from '@/lib/format';
import { ProofPanel } from '@/components/proof-panel';
import type { DrawInput } from '@/lib/draw/select';

export default async function Results({params}:{params:Promise<{slug:string}>}) {
  const {slug}=await params;
  const details=await eventBySlug(slug);
  if (!details) notFound();
  const {client,event}=details;
  const {data}=await client.rpc('public_draw_proof',{p_event:event.id});
  const proof=data as (DrawInput&{beacon:string;signature:string;orderedIds:string[];resultHash:string;drawnAt:string;winnerRows:{number:number;nickname:string}[]})|null;
  const {data:mine}=await client.from('event_entries').select('public_id').eq('event_id',event.id).maybeSingle();
  const ownRank=mine&&proof?proof.orderedIds.indexOf(mine.public_id):-1;
  return <><Link href={'/events/'+slug}>이벤트 상세</Link><h1>당첨 결과</h1><p>{event.title}</p>
    {!proof?<section className="panel"><h2>아직 결과가 공개되지 않았습니다</h2><p>발표 예정 {dateTime(event.announce_at)}</p></section>:<>
      <section className="panel"><p>추첨 {dateTime(proof.drawnAt)} · 유효 응모 {proof.candidates.length.toLocaleString()}건</p>
        <h2>당첨 번호</h2>{proof.winnerRows.length?<ol className="stack">{proof.winnerRows.map(r=><li key={r.number}><strong>{r.number}번</strong> · {r.nickname}</li>)}</ol>:<p>유효 응모가 없습니다.</p>}
        {mine&&<p>{ownRank<0?'이번 이벤트의 당첨 대상에 포함되지 않았습니다.':ownRank<proof.winnerCount?'당첨을 축하합니다.':'예비 당첨 순번 '+(ownRank-proof.winnerCount+1)+'번입니다.'}</p>}
        {ownRank>=0&&ownRank<proof.winnerCount&&<Link className="button" href="/mypage/wins">수령 안내 확인</Link>}
      </section><ProofPanel proof={proof}/></>}
  </>;
}

