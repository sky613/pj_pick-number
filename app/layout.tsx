import type { Metadata } from 'next';
import Link from 'next/link';
import { Bell, Search, UserRound } from 'lucide-react';
import 'pretendard/dist/web/static/pretendard.css';
import './globals.css';
import './catalog.css';

export const metadata: Metadata = { title: { default:'PICK NUMBER · 무료 이벤트', template:'%s · PICK NUMBER' }, description:'당신이 고른 번호, 새로운 가능성.' };

export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="ko"><body><a className="skip" href="#content">본문으로 건너뛰기</a>
    <header className="site-header"><div className="shell header-inner">
      <Link href="/" className="logo" aria-label="PICK NUMBER 홈"><span className="logo-mark">#</span>PICK<span>NUMBER</span></Link>
      <nav aria-label="주 메뉴"><Link href="/events">이벤트</Link><Link href="/events?status=ended">당첨 결과</Link><Link href="/business">기업 서비스</Link></nav>
      <div className="header-actions"><Link href="/events#search" aria-label="검색"><Search size={21}/></Link><Link href="/notifications" aria-label="알림"><Bell size={21}/></Link><Link href="/mypage" aria-label="마이페이지"><UserRound size={21}/></Link></div>
    </div></header>
    <main id="content" className="shell">{children}</main>
    <footer><div className="shell footer-inner"><strong>PICK NUMBER</strong><div><Link href="/terms">이용약관</Link><Link href="/privacy">개인정보 처리방침</Link><Link href="/business">기업 서비스</Link></div></div></footer>
  </body></html>;
}

