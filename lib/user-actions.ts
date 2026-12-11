'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from './supabase/server';

const uuid=z.uuid();
const go=(path:string,message:string)=>redirect(path+'?message='+encodeURIComponent(message));

export async function favorite(form:FormData) {
  const {client}=await requireUser();
  const id=uuid.safeParse(form.get('event'));
  if (!id.success) return;
  await client.rpc('toggle_favorite',{p_event:id.data});
  revalidatePath('/');
  revalidatePath('/events');
  revalidatePath('/mypage/favorites');
}

export async function reportEvent(form:FormData) {
  const {client}=await requireUser();
  const input=z.object({event:uuid,slug:z.string().regex(/^[a-zA-Z0-9-]{1,150}$/),reason:z.string().trim().min(3).max(500)}).safeParse(Object.fromEntries(form));
  if (!input.success) return;
  const {error}=await client.rpc('report_event',{p_event:input.data.event,p_reason:input.data.reason});
  return go('/events/'+input.data.slug,error?'신고를 제출하지 못했습니다.':'신고를 접수했습니다.');
}

export async function updateMember(form:FormData) {
  const {client}=await requireUser();
  if (form.get('operation')==='marketing') {
    const {error}=await client.rpc('withdraw_marketing');
    return go('/mypage',error?'설정을 저장하지 못했습니다.':'마케팅 수신 동의를 철회했습니다.');
  }
  if (form.get('operation')==='delete' && form.get('confirm')==='탈퇴') {
    const {error}=await client.rpc('deactivate_account');
    if (error) return go('/mypage','배송 또는 진행 중인 수령 정보를 확인해 주세요.');
    await client.auth.signOut();
    redirect('/');
  }
  return go('/mypage','입력값을 확인해 주세요.');
}

export async function respondClaim(form:FormData) {
  const {client}=await requireUser();
  const id=uuid.safeParse(form.get('claim'));
  const accept=form.get('response')==='accept';
  const shipping=z.object({recipient:z.string().trim().min(1).max(80),address:z.string().trim().min(5).max(300),phone:z.string().regex(/^[\d+ -]{8,25}$/)}).safeParse(Object.fromEntries(form));
  if (!id.success||(accept&&(!shipping.success||!form.has('consent')))||(!accept&&form.get('response')!=='decline')) return go('/mypage/wins','수령 정보와 제3자 제공 동의를 확인해 주세요.');
  const values=accept&&shipping.success?shipping.data:null;
  const {error}=await client.rpc('respond_claim',{p_claim:id.data,p_accept:accept,p_consent:accept&&form.has('consent'),p_recipient:values?.recipient??null,p_address:values?.address??null,p_phone:values?.phone??null});
  return go('/mypage/wins',error?'요청을 완료하지 못했습니다. 수령 기한과 입력값을 확인해 주세요.':accept?'수령을 확정했습니다.':'수령을 포기했습니다.');
}

export async function readNotification(form:FormData) {
  const {client,user}=await requireUser();
  const id=uuid.safeParse(form.get('id'));
  if (id.success) await client.from('notifications').update({read_at:new Date().toISOString()}).eq('id',id.data).eq('user_id',user.id);
  revalidatePath('/notifications');
}

