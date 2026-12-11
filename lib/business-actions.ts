'use server';
import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import sharp from 'sharp';
import { z } from 'zod';
import { privilegedDb, requireAdmin, requireUser } from './supabase/server';

const uuid = z.uuid();
const message = (url:string, value:string) => redirect(url + (url.includes('?') ? '&' : '?') + 'message=' + encodeURIComponent(value));
const errors: Record<string,string> = {PLAN_LIMIT:'현재 요금제의 한도를 초과했습니다.',PROHIBITED_TEXT:'제한된 문구를 수정해 주세요.',INVALID_TRANSITION:'현재 상태에서는 해당 작업을 수행할 수 없습니다.'};
const failure = (url:string, error:string) => message(url,errors[error] ?? '입력값과 권한을 확인해 주세요.');
const field = (form:FormData,name:string) => String(form.get(name) ?? '');

async function upload(file:File, folder:string, documents=false) {
  if (!file.size || file.size>5*1024*1024) throw new Error('INVALID_FILE');
  const bytes = Buffer.from(await file.arrayBuffer());
  const pdf = documents && file.type==='application/pdf' && bytes.subarray(0,5).toString()==='%PDF-';
  if (!pdf) {
    const { format } = await sharp(bytes,{limitInputPixels:25000000}).metadata();
    if (!['jpeg','png','webp'].includes(format ?? '')) throw new Error('INVALID_FILE');
  }
  const body = pdf ? bytes : await sharp(bytes,{limitInputPixels:25000000}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).webp().toBuffer();
  const bucket = documents ? 'business-documents' : 'product-images';
  const path = folder + '/' + randomUUID() + (pdf ? '.pdf' : '.webp');
  const storage = privilegedDb().storage.from(bucket);
  const result = await storage.upload(path,body,{contentType:pdf?'application/pdf':'image/webp'});
  if (result.error) throw result.error;
  return { path, storage };
}

export async function registerBusiness(form:FormData) {
  const {client,user} = await requireUser();
  const input = z.object({name:z.string().trim().min(2).max(100),number:z.string().regex(/^\d{10}$/)}).safeParse(Object.fromEntries(form));
  const file=form.get('document');
  if (!input.success || !(file instanceof File) || !user.email_confirmed_at) return message('/business/onboarding','사업자 정보와 등록증을 확인해 주세요.');
  const attachment=await upload(file,user.id,true).catch(()=>null);
  if (!attachment) return message('/business/onboarding','등록증을 업로드하지 못했습니다.');
  const {error}=await client.rpc('register_business',{p_name:input.data.name,p_number:input.data.number,p_document:attachment.path});
  if (error) { await attachment.storage.remove([attachment.path]); return failure('/business/onboarding',error.message); }
  redirect('/business/dashboard');
}

const amount = z.coerce.number().int().min(0).max(2147483647);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).transform(value=>new Date(value+'+09:00')).refine(value=>!Number.isNaN(value.getTime())).transform(value=>value.toISOString());
const eventInput=z.object({
  business_id:uuid, brand_id:uuid,title:z.string().trim().min(2).max(100),product:z.string().trim().min(1).max(100),
  description:z.string().trim().min(1).max(10000),category:z.enum(['디지털','패션','뷰티','생활용품','식품','취미','기타']),
  total_numbers:amount.min(1).max(100000),winner_count:amount.min(1),alternate_count:z.preprocess(v=>v===''?undefined:v,amount.optional()),
  claim_deadline_days:amount.min(3).max(14),prize_value_krw:amount,list_price_krw:amount,tax_payer:z.enum(['WINNER','BUSINESS']),
  start_at:date,end_at:date,announce_at:date,shipping_info:z.string().max(5000),event_terms:z.string().max(5000),
  blocked_numbers:z.string().max(100000).transform(value=>value.trim()?value.split(/[\s,]+/).map(Number):[])
    .pipe(z.array(z.number().int().min(1).max(100000)))
}).refine(v=>v.start_at<v.end_at && v.end_at<=v.announce_at);
export async function saveEvent(form:FormData) {
  const {client}=await requireUser();
  const id=uuid.safeParse(form.get('event_id'));
  const url=id.success?'/business/events/new?edit='+id.data:'/business/events/new';
  const input=eventInput.safeParse(Object.fromEntries(form));
  if (!input.success) return message(url,'이벤트 입력값과 일정을 확인해 주세요.');
  const {business_id,...payload}=input.data;
  const {data:allowed}=await client.rpc('is_business_member',{p_business:business_id,p_role:'MANAGER'});
  if (!allowed) return failure(url,'FORBIDDEN');
  const images=form.getAll('image').filter((file):file is File=>file instanceof File && file.size>0);
  if (images.length>4 || images.reduce((sum,file)=>sum+file.size,0)>5*1024*1024)
    return message(url,'상품 이미지는 최대 4장, 전체 5 MB까지 올릴 수 있습니다.');
  const uploads=await Promise.allSettled(images.map(image=>upload(image,business_id)));
  const attachments=uploads.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
  const cleanup=()=>Promise.allSettled(attachments.map(({storage,path})=>storage.remove([path])));
  if (attachments.length!==images.length) { await cleanup(); return message(url,'상품 이미지를 업로드하지 못했습니다.'); }
  const {data,error}=await client.rpc('save_event',{p_business:business_id,p_data:{...payload,image_paths:attachments.map(a=>a.path)},p_event:id.success?id.data:null});
  if (error) { await cleanup(); return failure(url,error.message); }
  if (form.has('submit_review')) {
    const review=await client.rpc('transition_event',{p_event:data,p_to:'PENDING_REVIEW'});
    if (review.error) return message('/business/events/'+data,'초안을 저장했습니다. '+(errors[review.error.message]??'검수 요청을 처리하지 못했습니다.'));
  }
  redirect('/business/events/'+data);
}

export async function businessMutation(form:FormData) {
  const {client}=await requireUser();
  const input=z.object({operation:z.enum(['set_brand','clone_event','transition_event','invite_member','accept_invitation','set_member_role','test_checkout','ship_claim','request_suspend']),id:uuid}).safeParse(Object.fromEntries(form));
  if (!input.success) return failure('/business/dashboard','INVALID_INPUT');
  const {id,operation}=input.data;
  const businessPage=(page:string)=>'/business/'+page+'?business='+id;
  const role=z.enum(['VIEWER','MANAGER']);
  const note=field(form,'reason').slice(0,500);
  switch(operation) {
    case 'set_brand': {
      const name=z.string().trim().min(1).max(100).safeParse(form.get('name'));
      const color=z.string().regex(/^#[a-fA-F0-9]{6}$/).safeParse(form.get('color'));
      if (!name.success||!color.success) return failure(businessPage('brands'),'INVALID_INPUT');
      const {error}=await client.rpc(operation,{p_business:id,p_name:name.data,p_color:color.data});
      return error?failure(businessPage('brands'),error.message):redirect(businessPage('brands'));
    }
    case 'clone_event': {
      const {data,error}=await client.rpc(operation,{p_event:id});
      return error?failure('/business/events/'+id,error.message):redirect('/business/events/'+data);
    }
    case 'transition_event': {
      const to=z.enum(['DRAFT','PENDING_REVIEW','CANCELLED']).safeParse(form.get('to'));
      if (!to.success) return failure('/business/events/'+id,'INVALID_INPUT');
      const {error}=await client.rpc(operation,{p_event:id,p_to:to.data});
      return error?failure('/business/events/'+id,error.message):redirect('/business/events/'+id);
    }
    case 'invite_member': {
      const email=z.email().max(254).safeParse(form.get('email'));
      const target=role.safeParse(form.get('role'));
      if (!email.success||!target.success) return failure(businessPage('settings'),'INVALID_INPUT');
      const {error}=await client.rpc(operation,{p_business:id,p_email:email.data,p_role:target.data});
      return error?failure(businessPage('settings'),error.message):redirect(businessPage('settings'));
    }
    case 'accept_invitation': {
      const {error}=await client.rpc(operation,{p_token:id});
      return error?failure('/business/settings',error.message):redirect('/business/dashboard');
    }
    case 'set_member_role': {
      const user=uuid.safeParse(form.get('user'));
      const target=role.safeParse(form.get('role'));
      if (!user.success||!target.success) return failure(businessPage('settings'),'INVALID_INPUT');
      const {error}=await client.rpc(operation,{p_business:id,p_user:user.data,p_role:target.data});
      return error?failure(businessPage('settings'),error.message):redirect(businessPage('settings'));
    }
    case 'test_checkout': {
      const plan=z.enum(['SINGLE','BUSINESS','AGENCY']).safeParse(form.get('plan'));
      const request=uuid.safeParse(form.get('request_id'));
      if (!plan.success||!request.success) return failure(businessPage('billing'),'INVALID_INPUT');
      const {error}=await client.rpc(operation,{p_business:id,p_plan:plan.data,p_request:request.data});
      return message(businessPage('billing'),error?errors[error.message]??'모의 결제를 처리하지 못했습니다.':'모의 결제가 완료되었습니다.');
    }
    case 'ship_claim': {
      const event=uuid.safeParse(form.get('event'));
      const status=z.enum(['SHIPPED','DELIVERED']).safeParse(form.get('status'));
      if (!event.success||!status.success) return failure('/business/events','INVALID_INPUT');
      const {error}=await client.rpc(operation,{p_claim:id,p_status:status.data,p_carrier:field(form,'carrier').slice(0,80),p_tracking:field(form,'tracking').slice(0,80)});
      const url='/business/events/'+event.data+'/winners';
      return error?failure(url,error.message):redirect(url);
    }
    case 'request_suspend': {
      const {error}=await client.rpc(operation,{p_event:id,p_reason:note});
      return message('/business/events/'+id,error?'중단 요청을 처리하지 못했습니다.':'관리자에게 중단을 요청했습니다.');
    }
  }
}

export async function adminMutation(form:FormData) {
  const {client}=await requireAdmin();
  const operation=field(form,'operation');
  const id=uuid.safeParse(form.get('id'));
  const reason=field(form,'reason').slice(0,500);
  const target=field(form,'to');
  if (operation==='verify') {
    const {data,error}=await client.rpc('verify_audit_log');
    return message('/admin/audit-logs',!error&&data?.admin&&data?.draw?'두 감사 로그의 해시 체인이 일치합니다.':'해시 체인을 확인해 주세요.');
  }
  if (operation==='plan') {
    const input=z.object({plan:z.enum(['FREE','SINGLE','BUSINESS','AGENCY']),price:amount,events:amount.min(1),entries:amount.min(1),
      period:z.preprocess(v=>v===''?null:v,amount.min(1).nullable())}).safeParse(Object.fromEntries(form));
    if (!input.success) return failure('/admin/settings','INVALID_INPUT');
    const v=input.data;
    const {error}=await client.rpc('update_plan',{p_plan:v.plan,p_price:v.price,p_events:v.events,p_entries:v.entries,p_period:v.period});
    return error?failure('/admin/settings',error.message):redirect('/admin/settings');
  }
  if (operation==='rule') {
    const term=z.string().trim().min(1).max(60).safeParse(form.get('term'));
    if (!term.success) return failure('/admin/settings','INVALID_INPUT');
    const {error}=await client.rpc('update_rule',{p_term:term.data,p_enabled:form.has('enabled')});
    return error?failure('/admin/settings',error.message):redirect('/admin/settings');
  }
  if (!id.success) return failure('/admin','INVALID_INPUT');
  if (operation==='document') {
    const {data}=await client.from('business_verifications').select('document_path').eq('business_id',id.data).maybeSingle();
    const link=data && (await privilegedDb().storage.from('business-documents').createSignedUrl(data.document_path,60,{download:true})).data?.signedUrl;
    if (link) redirect(link);
    return failure('/admin/businesses','INVALID_INPUT');
  }
  if (operation==='review_business' && ['APPROVED','REJECTED','SUSPENDED'].includes(target)) {
    const {error}=await client.rpc(operation,{p_business:id.data,p_status:target,p_reason:reason});
    return error?failure('/admin/businesses',error.message):redirect('/admin/businesses');
  }
  if (operation==='give_entitlement' && ['SINGLE','BUSINESS','AGENCY'].includes(target)) {
    const {error}=await client.rpc(operation,{p_business:id.data,p_plan:target});
    return error?failure('/admin/businesses',error.message):redirect('/admin/businesses');
  }
  if (operation==='transition_event' && ['SCHEDULED','REJECTED','SUSPENDED','ACTIVE','CANCELLED','DRAWING'].includes(target)) {
    const {error}=await client.rpc(operation,{p_event:id.data,p_to:target,p_reason:reason});
    return error?failure('/admin/events',error.message):redirect('/admin/events');
  }
  if (operation==='resolve_report') {
    const {error}=await client.rpc(operation,{p_report:id.data});
    return error?failure('/admin/reports',error.message):redirect('/admin/reports');
  }
  return failure('/admin','INVALID_INPUT');
}

