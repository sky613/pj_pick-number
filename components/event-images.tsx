'use client';
import { useState } from 'react';
import { ChevronLeft,ChevronRight,Gift } from 'lucide-react';

export function EventImages({images,name}:{images:string[];name:string}) {
  const [current,setCurrent]=useState(0);
  if (!images.length) return <div className="event-placeholder" aria-hidden="true"><Gift size={52}/></div>;
  return <section className="image-slider" aria-label="상품 이미지">
    {/* eslint-disable-next-line @next/next/no-img-element -- Business uploads are pre-resized and WebP-encoded. */}
    <img src={images[current]} alt={name}/>
    {images.length>1&&<div className="inline"><button className="ghost" aria-label="이전 이미지" onClick={()=>setCurrent((current+images.length-1)%images.length)}><ChevronLeft size={18}/></button>
    <span aria-live="polite">{current+1} / {images.length}</span><button className="ghost" aria-label="다음 이미지" onClick={()=>setCurrent((current+1)%images.length)}><ChevronRight size={18}/></button></div>}
  </section>;
}

