import { notFound } from 'next/navigation';
import { eventBySlug,isOpen } from '@/lib/catalog';
import { NumberGrid } from '@/components/number-grid';
import Link from 'next/link';

export default async function EntryPage({params}:{params:Promise<{slug:string}>}) {
  const {slug}=await params;
  const details=await eventBySlug(slug);
  if (!details) notFound();
  const {event,client}=details;
  const [{data:numbers},{data:{user}}]=await Promise.all([client.rpc('event_numbers',{p_event:event.id}),client.auth.getUser()]);
  const allowTest=process.env.ALLOW_TURNSTILE_TEST_KEYS==='true'&&(process.env.NODE_ENV==='development'||process.env.VERCEL_ENV==='preview');
  const siteKey=process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || (allowTest ? '1x00000000000000000000AA' : '');
  return <><Link href={'/events/'+slug}>이벤트 상세</Link><h1>응모 번호 고르기</h1><p>{event.title}</p>
    <div className="notice">어떤 번호를 고르든 당첨 확률은 같습니다. 마감 시점의 유효 응모자 중에서 무작위로 추첨합니다.</div>
    {!isOpen(event)&&!numbers?.mine&&<p className="panel">현재 응모할 수 없는 이벤트입니다.</p>}
    {isOpen(event)&&!user&&<p className="panel"><Link className="button" href="/login">로그인하고 무료 응모</Link></p>}
    {numbers&&<NumberGrid eventId={event.id} total={event.total_numbers} initial={numbers} canEnter={Boolean(isOpen(event)&&user)} siteKey={siteKey}/>}
  </>;
}

