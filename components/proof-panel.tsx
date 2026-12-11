'use client';
import { useState } from 'react';
import type { DrawInput } from '@/lib/draw/select';

export function ProofPanel({proof}:{proof:DrawInput&{beacon:string;signature:string;orderedIds:string[];resultHash:string}}) {
  const [message,setMessage]=useState('');
  const fields=[['시드 커밋',proof.commitment],['공개 시드',proof.seed],['후보 목록 해시',proof.listHash],['비콘 라운드',proof.round],
    ['비콘 난수',proof.beacon],['비콘 서명',proof.signature],['결과 해시',proof.resultHash]];
  const url='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(proof));
  return <section className="panel"><h2>공개 검증 정보</h2><p>결과를 수정하면 공개된 해시와 어긋나 누구나 알아챌 수 있습니다.</p>
    <dl className="facts">{fields.map(([key,value])=><div key={key}><dt>{key}</dt><dd><code>{value}</code></dd></div>)}</dl>
    <a className="button ghost" download="proof.json" href={url}>후보 목록과 검증 정보 다운로드</a>
    <form className="inline" onSubmit={event=>{event.preventDefault();const id=String(new FormData(event.currentTarget).get('receipt')).trim().toLowerCase();
      setMessage(proof.candidates.some(entry=>entry.public_id===id)?'후보 목록에 영수증 ID가 있습니다.':'후보 목록에서 해당 ID를 찾지 못했습니다.');}}>
      <label>내 영수증 ID<input name="receipt" required maxLength={36}/></label><button>후보 목록 확인</button></form>
    <p role="status">{message}</p>
  </section>;
}

