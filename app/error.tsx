'use client';
export default function ErrorPage({reset}:{reset:()=>void}) { return <section className="panel"><h1>페이지를 불러오지 못했습니다</h1><p>인터넷 연결 상태를 확인하고 다시 시도해 주세요.</p><button onClick={reset}>다시 시도</button></section>; }
