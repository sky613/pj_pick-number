'use client';
import { useState } from 'react';
import { browserDb } from '@/lib/supabase/browser';
import { verifyMfa } from '@/lib/auth-actions';

export function MfaEnroll() {
  const [factor,setFactor] = useState<{id:string;secret:string}>();
  const [notice,setNotice] = useState('');
  async function enroll() {
    const result = await browserDb()?.auth.mfa.enroll({factorType:'totp'});
    if (result?.data) setFactor({id:result.data.id,secret:result.data.totp.secret});
    else setNotice('인증 앱을 등록하지 못했습니다.');
  }
  return factor ? <form action={verifyMfa}><p>인증 앱에 다음 설정 키를 입력하세요.</p><code>{factor.secret}</code>
    <input type="hidden" name="factor" value={factor.id}/><label>인증 코드<input name="code" inputMode="numeric" pattern="[0-9]{6}" required/></label><button>등록 확인</button></form>
    : <><button onClick={enroll}>인증 앱 등록</button><p role="status">{notice}</p></>;
}

