import { createHmac } from 'node:crypto';
import { NextRequest,NextResponse } from 'next/server';
import { z } from 'zod';
import { configured,privilegedDb } from '@/lib/supabase/server';
import { sameOrigin } from '@/lib/request';
import { traffic } from '@/lib/analytics';

const input=traffic.extend({event:z.uuid()});
export async function POST(request:NextRequest) {
  if (!sameOrigin(request)) return new NextResponse(null,{status:403});
  const data=input.safeParse(await request.json().catch(()=>null));
  if (!data.success) return new NextResponse(null,{status:422});
  const key=process.env.ANALYTICS_HMAC_KEY;
  const ip=request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim()||
    (process.env.NODE_ENV==='development'?request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()??'localhost':null);
  if (!configured||!key||!ip) return new NextResponse(null,{status:204});
  const day=new Intl.DateTimeFormat('en-CA',{dateStyle:'short',timeZone:'Asia/Seoul'}).format(new Date());
  const salt=createHmac('sha256',key).update(day).digest();
  const {event,source,medium,campaign}=data.data;
  const {error}=await privilegedDb().rpc('record_event_view',{p_event:event,p_visitor:createHmac('sha256',salt).update(ip).digest('hex'),
    p_source:source??null,p_medium:medium??null,p_campaign:campaign??null});
  return new NextResponse(null,{status:error?503:204});
}

