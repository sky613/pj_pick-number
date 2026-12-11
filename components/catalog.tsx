import Link from 'next/link';
import { ArrowRight, Clock3, Gift, Heart, LayoutGrid, Laptop, Shirt, Sparkles, House, Coffee, Gamepad2, Shapes } from 'lucide-react';
import { favorite } from '@/lib/user-actions';
import { eventLabel, isOpen, type Event } from '@/lib/catalog';
import { categories, dateTime, imageUrl, won } from '@/lib/format';

const icons=[LayoutGrid,Laptop,Shirt,Sparkles,House,Coffee,Gamepad2,Shapes];
export function CategoryNav({selected}:{selected?:string}) {
  return <nav className="category-nav" aria-label="카테고리">
    {['전체',...categories].map((label,i)=>{const Icon=icons[i];const on=selected===label||(!selected&&i===0);return <Link key={label} href={i?'/events?category='+encodeURIComponent(label):'/events'} aria-current={on?'page':undefined}><Icon size={19}/>{label}</Link>;})}
  </nav>;
}
export function EventVisual({src,alt}:{src?:string;alt:string}) {
  return src ?
    // eslint-disable-next-line @next/next/no-img-element -- Business uploads are pre-resized and WebP-encoded.
    <img loading="lazy" src={src} alt={alt}/>
    : <div className="event-placeholder" aria-hidden="true"><Gift size={36}/></div>;
}
export function Cards({events,favorites,empty='표시할 이벤트가 없습니다.'}:{events:Event[];favorites:Set<string>;empty?:string}) {
  if (!events.length) return <section className="empty"><Gift size={30}/><p>{empty}</p></section>;
  return <div className="cards">{events.map(e=>{
    const active=isOpen(e);
    return <article className="card" key={e.id}>
      <div className="card-image"><Link href={'/events/'+e.slug} aria-label={e.title}><EventVisual src={imageUrl(e.catalog.images[0])} alt=""/></Link>
        <span className={'chip '+(active?'chip-open':'')}>{eventLabel(e)}{e.is_demo?' · 데모':''}</span>
        <form action={favorite}><input type="hidden" name="event" value={e.id}/><button className="heart" aria-label={favorites.has(e.id)?'찜 해제':'찜 추가'} aria-pressed={favorites.has(e.id)}><Heart size={19} fill={favorites.has(e.id)?'currentColor':'none'}/></button></form>
      </div>
      <div className="card-body"><small>{e.catalog.brand} · {e.category}</small><h3><Link href={'/events/'+e.slug}>{e.title}</Link></h3><p>{e.catalog.product} <span className="muted">정상가 {won(e.list_price_krw)}</span></p>
        <div className="card-meta"><span><Clock3 size={16}/>{dateTime(e.end_at)}</span><span>{e.entry_count.toLocaleString()}명 참여</span></div>
        <Link className="card-link" href={'/events/'+e.slug}>{active?'무료 참여':eventLabel(e)==='결과 공개'?'당첨 결과':'이벤트 상세'}<ArrowRight size={16}/></Link>
      </div>
    </article>;
  })}</div>;
}

