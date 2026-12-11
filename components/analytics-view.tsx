'use client';
import { useEffect,useRef } from 'react';
import { trafficFromUrl,trafficTag } from '@/lib/analytics';

export function AnalyticsView({event}:{event:string}) {
  const sent=useRef('');
  useEffect(()=>{
    if (sent.current===event) return;
    sent.current=event;
    const tags=trafficFromUrl(window.location.href);
    if (!tags.source&&document.referrer) {
      const referrer=new URL(document.referrer);
      if (referrer.origin!==window.location.origin) tags.source=trafficTag.safeParse(referrer.hostname).data;
    }
    if (tags.source||tags.medium||tags.campaign) {
      try { sessionStorage.setItem('event-source:'+event,JSON.stringify(tags)); } catch {}
    }
    void fetch('/api/analytics/view',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({
      event,...tags
    })}).catch(()=>{});
  },[event]);
  return null;
}

