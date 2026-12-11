'use client';
import { useRef, useState } from 'react';
import { saveEvent } from '@/lib/business-actions';
import { categories } from '@/lib/format';

const steps=['기본 정보','상품','이벤트 설정','브랜드 디자인','미리보기'];
type Defaults = {id?:string;title?:string;category?:string;product?:string;description?:string;list_price_krw?:number;total_numbers?:number;
  blocked_numbers?:string;winner_count?:number;alternate_count?:number;claim_deadline_days?:number;prize_value_krw?:number;tax_payer?:string;
  start_at?:string;end_at?:string;announce_at?:string;shipping_info?:string;event_terms?:string;brand_id?:string};

export function EventWizard({business,brands,initial={}}:{business:string;brands:{id:string;name:string}[];initial?:Defaults}) {
  const [step,setStep]=useState(0);
  const [preview,setPreview]=useState<{title:string;product:string;description:string;date:string}>();
  const form=useRef<HTMLFormElement>(null);
  function next() {
    const panel=form.current?.querySelectorAll('fieldset')[step];
    const invalid=panel?.querySelector<HTMLInputElement>(':invalid');
    if (invalid) {invalid.reportValidity();return;}
    const data=form.current && new FormData(form.current);
    if (step===3 && data) setPreview({title:String(data.get('title')),product:String(data.get('product')),description:String(data.get('description')),date:String(data.get('end_at')).replace('T',' ')});
    setStep(step+1);
  }
  return <form action={saveEvent} ref={form} className="panel" onSubmit={event=>{
    if (step<4) {event.preventDefault();next();}
  }}>
    <p aria-live="polite"><strong>{step+1} / 5</strong> · {steps[step]}</p>
    <input type="hidden" name="business_id" value={business}/>{initial.id && <input type="hidden" name="event_id" value={initial.id}/>}
    <fieldset hidden={step!==0} className="stack"><legend>기본 정보</legend>
      <label>이벤트 제목<input name="title" minLength={2} maxLength={100} defaultValue={initial.title} required/></label>
      <label>카테고리<select name="category" defaultValue={initial.category}>{categories.map(category=><option key={category}>{category}</option>)}</select></label>
    </fieldset>
    <fieldset hidden={step!==1} className="stack"><legend>상품</legend>
      <label>상품명<input name="product" maxLength={100} defaultValue={initial.product} required/></label>
      <label>설명 (Markdown)<textarea name="description" maxLength={10000} defaultValue={initial.description} required/></label>
      <label>정상가 (원)<input name="list_price_krw" type="number" min={0} defaultValue={initial.list_price_krw??0} required/></label>
      <label>상품 이미지 (최대 4장, 전체 5 MB)<input name="image" type="file" multiple accept="image/jpeg,image/png,image/webp"/></label>
    </fieldset>
    <fieldset hidden={step!==2} className="stack"><legend>이벤트 설정 · 한국 표준시</legend>
      <div className="two-col">
        <label>번호 수<input name="total_numbers" type="number" min={1} max={100000} defaultValue={initial.total_numbers??100} required/></label>
        <label>제외 번호 (쉼표 구분)<input name="blocked_numbers" defaultValue={initial.blocked_numbers}/></label>
        <label>당첨 인원<input name="winner_count" type="number" min={1} defaultValue={initial.winner_count??1} required/></label>
        <label>예비 인원 (기본 50%, 올림)<input name="alternate_count" type="number" min={0} defaultValue={initial.alternate_count}/></label>
        <label>수령 기한 (일)<input name="claim_deadline_days" type="number" min={3} max={14} defaultValue={initial.claim_deadline_days??7} required/></label>
        <label>경품가액 (원)<input name="prize_value_krw" type="number" min={0} defaultValue={initial.prize_value_krw} required/></label>
        <label>제세공과금 부담 주체<select name="tax_payer" defaultValue={initial.tax_payer}><option value="WINNER">당첨자</option><option value="BUSINESS">기업</option></select></label>
        <label>시작<input type="datetime-local" name="start_at" defaultValue={initial.start_at} required/></label>
        <label>마감<input type="datetime-local" name="end_at" defaultValue={initial.end_at} required/></label>
        <label>발표<input type="datetime-local" name="announce_at" defaultValue={initial.announce_at} required/></label>
      </div>
      <label>배송 안내<textarea name="shipping_info" defaultValue={initial.shipping_info}/></label><label>이벤트 약관<textarea name="event_terms" defaultValue={initial.event_terms}/></label>
    </fieldset>
    <fieldset hidden={step!==3} className="stack"><legend>브랜드 디자인</legend>
      <label>브랜드<select name="brand_id" defaultValue={initial.brand_id} required>{brands.map(brand=><option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
    </fieldset>
    {step===4 && preview && <section className="panel mobile-preview"><small>모바일 미리보기</small><h2>{preview.title}</h2><strong>{preview.product}</strong><p>{preview.description}</p><p>{preview.date} 마감</p><span className="button">무료 응모</span></section>}
    <div className="inline">{step>0&&<button type="button" className="ghost" onClick={()=>setStep(step-1)}>이전</button>}
      {step<4?<button type="button" onClick={next}>다음</button>:<><button className="secondary">초안 저장</button><button name="submit_review" value="true">저장 및 검수 요청</button></>}</div>
  </form>;
}

