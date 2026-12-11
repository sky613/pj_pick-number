import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const client = await db();
  if (client && code && !(await client.auth.exchangeCodeForSession(code)).error) return NextResponse.redirect(new URL('/',request.url));
  return NextResponse.redirect(new URL('/login?message=' + encodeURIComponent('이메일 인증 링크를 확인해 주세요.'),request.url));
}

