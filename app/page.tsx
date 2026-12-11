import Link from 'next/link';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { events, isOpen } from '@/lib/catalog';
import { Cards, CategoryNav } from '@/components/catalog';
import { requestTime } from '@/lib/format';
import { HeroCopy } from '@/components/hero-copy';

export default async function Home() {
  const [result,active,closed]=await Promise.all([events(),events({status:'open',limit:3}),events({status:'ended',limit:3})]);
  const now=requestTime();
  const live=active.events.filter(e=>isOpen(e,now));
  const ended=closed.events;
  return <>
    <section className="hero home-hero"><HeroCopy>
      <p className="hero-label">브랜드 무료 이벤트</p>
      <h1>당신이 고른 번호,<br/><span>새로운 가능성.</span></h1>
      <p>관심 있는 브랜드의 이벤트에서 번호 하나를 골라 보세요.<br className="desktop"/> 누구나 무료로 응모할 수 있어요.</p>
      <Link className="button" href="/events">이벤트 둘러보기 <ArrowRight size={18}/></Link>
    </HeroCopy></section>
    <CategoryNav/>
    {!result.configured&&<p className="notice">Supabase 연결을 설정하면 등록된 이벤트가 표시됩니다.</p>}
    <section className="home-section"><div className="section-head"><h2>진행 중인 이벤트</h2><Link href="/events?status=open">전체 보기 <ChevronRight size={17}/></Link></div>
    <Cards events={live.slice(0,3)} favorites={result.favorites} empty="진행 중인 이벤트가 없습니다."/></section>
    <section className="home-section"><div className="section-head"><h2>새로 등록된 이벤트</h2><Link href="/events">전체 보기 <ChevronRight size={17}/></Link></div>
    <Cards events={result.events.filter(e=>isOpen(e,now)||Date.parse(e.start_at)>now).slice(0,3)} favorites={result.favorites}/></section>
    <section className="home-section"><div className="section-head"><h2>마감 및 당첨 결과</h2><Link href="/events?status=ended">전체 보기 <ChevronRight size={17}/></Link></div>
    <Cards events={ended.slice(0,3)} favorites={result.favorites} empty="마감한 이벤트가 없습니다."/></section>
  </>;
}

