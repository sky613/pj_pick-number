import { NextRequest,NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/supabase/server';

const csv=(value:unknown)=>{const text=String(value??'');return '"'+((/^[\s]*[=+@-]/.test(text)?"'":'')+text).replace(/"/g,'""')+'"';};
export async function GET(_request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const id=z.uuid().safeParse((await params).id);
  const client=await db();
  if (!id.success||!client) return new NextResponse(null,{status:404});
  const {data:event}=await client.from('events').select('business_id').eq('id',id.data).maybeSingle();
  if (!event||!(await client.rpc('is_business_member',{p_business:event.business_id})).data) return new NextResponse(null,{status:403});
  const output=['day,kind,source,medium,campaign,count'];
  const pageSize=500;
  for (let index=0;;index+=pageSize) {
    const {data,error}=await client.from('analytics_daily').select('day,kind,source,medium,campaign,count').eq('event_id',id.data)
      .order('day').order('kind').order('source').order('medium').order('campaign').range(index,index+pageSize-1);
    if (error) return new NextResponse(null,{status:503});
    for (const row of data??[]) output.push([row.day,row.kind,row.source,row.medium,row.campaign,row.count].map(csv).join(','));
    if (!data||data.length<pageSize) break;
  }
  return new NextResponse('\uFEFF'+output.join('\r\n'),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="event-analytics.csv"','Cache-Control':'private, no-store'}});
}

