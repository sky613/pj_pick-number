import Link from 'next/link';
import { Building2, TicketCheck, ChartNoAxesCombined } from 'lucide-react';

export default function BusinessHome() {
  return <><section className="hero business-hero"><div><Building2 size={30}/><h1>새로운 고객에게<br/>브랜드를 소개하세요.</h1><p>경품 이벤트를 만들고, 무료 응모와 추첨을 한 곳에서 운영하세요.</p><div className="inline"><Link className="button" href="/business/onboarding">기업 등록</Link><Link className="button ghost" href="/business/dashboard">기업 대시보드</Link></div></div></section>
  <div className="two-col"><section className="panel"><TicketCheck/><h2>이벤트 운영</h2><p>참여 번호, 경품, 수령 기한을 설정하고 검수를 요청하세요.</p></section><section className="panel"><ChartNoAxesCombined/><h2>실측 데이터</h2><p>방문과 참여 데이터를 확인해 다음 이벤트를 준비하세요.</p></section></div></>;
}

