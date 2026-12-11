'use client';
import { useState } from 'react';

export function ShareTools({url,qr}:{url:string;qr:string}) {
  const [link,setLink]=useState(url);
  const [message,setMessage]=useState('');
  return <section className="panel"><h2>이벤트 공유</h2>
    {/* eslint-disable-next-line @next/next/no-img-element -- QR is a generated data URL */}
    <img src={qr} alt="이벤트 링크 QR 코드" width={160} height={160}/>
    <form onSubmit={event=>{event.preventDefault();const result=new URL(url); const form=new FormData(event.currentTarget);
      for (const key of ['utm_source','utm_medium','utm_campaign']) {const value=String(form.get(key)??'').trim();if(value) result.searchParams.set(key,value);}
      setLink(result.href);setMessage('공유 링크를 만들었습니다.');}} className="inline">
      <label>출처<input name="utm_source" pattern="[A-Za-z0-9_.\\-]{1,80}" maxLength={80}/></label><label>매체<input name="utm_medium" pattern="[A-Za-z0-9_.\\-]{1,80}" maxLength={80}/></label><label>캠페인<input name="utm_campaign" pattern="[A-Za-z0-9_.\\-]{1,80}" maxLength={80}/></label><button>UTM 링크 만들기</button>
    </form><p><code>{link}</code></p><button onClick={async()=>{try {await navigator.clipboard.writeText(link);setMessage('링크를 복사했습니다.');}catch{setMessage('링크를 선택해 복사해 주세요.');}}}>링크 복사</button><p role="status">{message}</p>
  </section>;
}

