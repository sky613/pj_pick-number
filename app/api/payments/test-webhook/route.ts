import { createHmac,timingSafeEqual } from 'node:crypto';
import { NextRequest,NextResponse } from 'next/server';
import { z } from 'zod';

const event=z.object({id:z.uuid(),mode:z.literal('TEST')});
export async function POST(request:NextRequest) {
  const secret=process.env.TEST_PAYMENT_WEBHOOK_SECRET;
  if (!secret) return new NextResponse(null,{status:404});
  const signature=request.headers.get('x-pick-signature')??'';
  const timestamp=request.headers.get('x-pick-timestamp')??'';
  if (!/^[0-9a-f]{64}$/.test(signature)||!/^\d{10}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300)
    return new NextResponse(null,{status:403});
  const text=await request.text();
  if (text.length>16384) return new NextResponse(null,{status:413});
  const expected=createHmac('sha256',secret).update(timestamp+'.'+text).digest();
  if (!timingSafeEqual(expected,Buffer.from(signature,'hex'))) return new NextResponse(null,{status:403});
  let payload: unknown;
  try { payload=JSON.parse(text); } catch { return new NextResponse(null,{status:422}); }
  if (!event.safeParse(payload).success) return new NextResponse(null,{status:422});
  return new NextResponse(null,{status:204});
}

