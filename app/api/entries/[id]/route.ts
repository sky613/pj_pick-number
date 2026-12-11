import { NextRequest,NextResponse } from 'next/server';
import { z } from 'zod';
import { db,privilegedDb } from '@/lib/supabase/server';
import { traffic } from '@/lib/analytics';
import { sameOrigin } from '@/lib/request';

const input=traffic.extend({number:z.number().int().min(1).max(100000),token:z.string().min(1).max(2048)});
const status:Record<string,number>={NUMBER_TAKEN:409,ALREADY_ENTERED:409,FULL:409,CLOSED:409,UNAVAILABLE:422,ACCOUNT_REQUIRED:403,RATE_LIMIT:429};

export async function GET(_request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const id=z.uuid().safeParse((await params).id);
  const client=await db();
  if (!id.success||!client) return NextResponse.json(null,{status:404});
  const {data,error}=await client.rpc('event_numbers',{p_event:id.data});
  return NextResponse.json(data,{status:error?503:data?200:404,headers:{'Cache-Control':'private, no-store'}});
}

export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  const site=process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin;
  if (!sameOrigin(request)) return NextResponse.json({error:'ORIGIN'},{status:403});
  const id=z.uuid().safeParse((await params).id);
  const data=input.safeParse(await request.json().catch(()=>null));
  if (!id.success||!data.success) return NextResponse.json({error:'INVALID_INPUT'},{status:422});
  const client=await db();
  const user=(await client?.auth.getUser())?.data.user;
  if (!user?.email_confirmed_at) return NextResponse.json({error:'ACCOUNT_REQUIRED'},{status:401});
  const allowTest=process.env.ALLOW_TURNSTILE_TEST_KEYS==='true'&&(process.env.NODE_ENV==='development'||process.env.VERCEL_ENV==='preview');
  const secret=process.env.TURNSTILE_SECRET_KEY || (allowTest?'1x0000000000000000000000000000000AA':'');
  if (!secret || (!allowTest && /^\d+x0{20}/.test(secret))) return NextResponse.json({error:'CONFIGURATION'},{status:503});
  const checked=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
    method:'POST',body:new URLSearchParams({secret,response:data.data.token}),signal:AbortSignal.timeout(7000)
  }).then(r=>r.ok?r.json():null).catch(()=>null);
  if (!checked?.success || (!allowTest&&(checked.hostname!==new URL(site).hostname||checked.action!=='entry')))
    return NextResponse.json({error:'TURNSTILE'},{status:403});
  const {number,source,medium,campaign}=data.data;
  const {data:result,error}=await privilegedDb().rpc('submit_entry',{p_user:user.id,p_event:id.data,p_number:number,p_source:source??null,p_medium:medium??null,p_campaign:campaign??null});
  if (error) return NextResponse.json({error:'SERVER'},{status:503});
  return NextResponse.json(result,{status:result?.error?status[result.error]??400:201});
}

