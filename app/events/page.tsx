import { Cards, CategoryNav } from '@/components/catalog';
import { events } from '@/lib/catalog';
import Link from 'next/link';

export default async function EventList({searchParams}:{searchParams:Promise<{category?:string;q?:string;sort?:string;status?:string;page?:string}>}) {
  const query=await searchParams;
  const one=(value:unknown)=>typeof value==='string'?value:undefined;
  const filters={category:one(query.category),q:one(query.q),sort:one(query.sort),status:one(query.status)};
  const page=typeof query.page==='string'&&/^\d{1,3}$/.test(query.page)?Math.max(1,Math.min(417,Number(query.page))):1;
  const pageSize=24;
  const result=await events({...filters,offset:(page-1)*pageSize,limit:pageSize+1});
  const pageLink=(target:number)=>({pathname:'/events',query:{...Object.fromEntries(Object.entries(filters).filter(([,value])=>value)),page:target}});
  return <><h1>이벤트</h1><CategoryNav selected={filters.category}/>
    <form className="panel inline" id="search" action="/events">
      {filters.category&&<input type="hidden" name="category" value={filters.category}/>}
      <label>이벤트 검색<input type="search" name="q" maxLength={100} defaultValue={filters.q} placeholder="상품명 또는 브랜드"/></label>
      <label>진행 상태<select name="status" defaultValue={filters.status}><option value="">전체</option><option value="open">진행 중</option><option value="ended">종료</option></select></label>
      <label>정렬<select name="sort" defaultValue={filters.sort??'new'}><option value="new">최신순</option><option value="deadline">마감일순</option><option value="popular">인기순</option></select></label>
      <button>검색</button>
    </form>
    <Cards events={result.events.slice(0,pageSize)} favorites={result.favorites} empty={result.configured?'조건에 맞는 이벤트가 없습니다.':'Supabase 연결을 설정하면 이벤트가 표시됩니다.'}/>
    {(page>1||result.events.length>pageSize)&&<nav className="pagination" aria-label="이벤트 목록 페이지">
      {page>1&&<Link className="button ghost" href={pageLink(page-1)}>이전</Link>}<span>{page}페이지</span>
      {result.events.length>pageSize&&page<417&&<Link className="button ghost" href={pageLink(page+1)}>다음</Link>}
    </nav>}</>;
}

