'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { db, requireUser } from './supabase/server';

const credentials = z.object({ email: z.email().max(254), password: z.string().min(8).max(128) });
const go = (path: string, message: string) => redirect(path + '?message=' + encodeURIComponent(message));

export async function signUp(form: FormData) {
  const input = credentials.safeParse(Object.fromEntries(form));
  const nickname = z.string().trim().min(1).max(30).safeParse(form.get('nickname'));
  if (!input.success || !nickname.success || !form.has('age') || !form.has('terms') || !form.has('privacy'))
    go('/signup','입력값과 필수 동의를 확인해 주세요.');
  const client = await db();
  if (!client || !input.success || !nickname.success) return go('/signup','Supabase 설정을 확인해 주세요.');
  const { error } = await client.auth.signUp({
    ...input.data,
    options: { emailRedirectTo: new URL('/auth/callback',process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').href,
      data: { nickname: nickname.data, age_verified: true, terms: true, privacy: true, marketing: form.has('marketing') } },
  });
  if (error) go('/signup','가입 요청을 처리하지 못했습니다.');
  go('/login','인증 이메일을 확인한 후 로그인해 주세요.');
}

export async function signIn(form: FormData) {
  const input = credentials.safeParse(Object.fromEntries(form));
  const client = await db();
  if (!client || !input.success) return go('/login','이메일과 비밀번호 또는 서버 설정을 확인해 주세요.');
  const { error } = await client.auth.signInWithPassword(input.data);
  if (error) go('/login','이메일 인증 여부와 로그인 정보를 확인해 주세요.');
  redirect('/');
}

export async function signOut() {
  await (await db())?.auth.signOut();
  redirect('/');
}

export async function verifyMfa(form: FormData) {
  const { client } = await requireUser();
  const code = z.string().regex(/^\d{6}$/).safeParse(form.get('code'));
  const factor = z.uuid().safeParse(form.get('factor'));
  if (!code.success || !factor.success) return go('/mfa','인증 코드를 확인해 주세요.');
  const { error } = await client.auth.mfa.challengeAndVerify({ factorId: factor.data, code: code.data });
  if (error) go('/mfa','인증 코드를 확인해 주세요.');
  redirect('/admin');
}

