import { NextRequest } from 'next/server';

export function sameOrigin(request:NextRequest) {
  const origin=new URL(process.env.NEXT_PUBLIC_SITE_URL??request.nextUrl.origin).origin;
  return request.headers.get('origin')===origin;
}

