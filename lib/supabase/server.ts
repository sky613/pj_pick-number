import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

export async function db() {
  if (!configured) return null;
  const jar = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (values) => { try { values.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch {} },
    },
  });
}

export function privilegedDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!configured || !key) throw new Error('서버의 Supabase 설정이 필요합니다.');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireUser() {
  const client = await db();
  const user = (await client?.auth.getUser())?.data.user;
  if (!client || !user) redirect('/login');
  return { client, user };
}

export async function requireAdmin() {
  const context = await requireUser();
  const { data } = await context.client.rpc('is_admin');
  if (!data) redirect('/mfa');
  return context;
}

