import { db } from './supabase/server';

export type Catalog = {brand:string;business:string;product:string;description:string;color:string;images:string[]};
export type Event = {
  id:string;slug:string;title:string;category:string;status:string;start_at:string;end_at:string;announce_at:string;entry_count:number;max_entries:number;
  total_numbers:number;winner_count:number;alternate_count:number;list_price_krw:number;prize_value_krw:number;tax_payer:string;
  shipping_info:string;event_terms:string;claim_deadline_days:number;is_demo:boolean;created_at:string;catalog:Catalog;
};
const visible=['SCHEDULED','ACTIVE','CLOSED','DRAWING','DRAWN','COMPLETED'];
export function isOpen(event:Event,now=Date.now()) {
  return ['SCHEDULED','ACTIVE'].includes(event.status)&&Date.parse(event.start_at)<=now&&now<Date.parse(event.end_at)&&event.entry_count<event.max_entries;
}
export function eventLabel(event:Event) {
  if (isOpen(event)) return '응모 가능';
  if (Date.parse(event.start_at)>Date.now()) return '시작 예정';
  return ['DRAWN','COMPLETED'].includes(event.status)&&Date.parse(event.announce_at)<=Date.now()?'결과 공개':'응모 마감';
}

export async function events(options:{category?:string;q?:string;sort?:string;status?:string;offset?:number;limit?:number}={}) {
  const client=await db();
  if (!client) return {events:[] as Event[],favorites:new Set<string>(),configured:false};
  const {data,error}=await client.rpc('catalog_list',{
    p_category:options.category??null,p_search:options.q?.trim().slice(0,100)||null,p_sort:options.sort??'new',p_status:options.status??null,
    p_offset:options.offset??0,p_limit:options.limit??25
  });
  if (error) throw new Error('이벤트 목록을 불러오지 못했습니다.');
  const {data:favorites}=await client.from('event_favorites').select('event_id');
  return {events:(data??[]) as Event[],favorites:new Set((favorites??[]).map(f=>f.event_id)),configured:true};
}
export async function eventBySlug(slug:string) {
  const client=await db();
  if (!client || slug.length>150) return null;
  const {data:event,error}=await client.from('events').select('*').eq('slug',slug).in('status',visible).maybeSingle();
  if (error) throw new Error('이벤트를 불러오지 못했습니다.');
  if (!event) return null;
  const {data:catalog}=await client.rpc('catalog_event',{p_event:event.id});
  return catalog?{client,event:{...event,catalog} as Event}:null;
}

