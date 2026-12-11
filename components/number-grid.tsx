'use client';
import { useEffect,useMemo,useRef,useState } from 'react';
import { Check,Lock,Shuffle } from 'lucide-react';
import { Turnstile,type TurnstileInstance } from '@marsidev/react-turnstile';
import { browserDb } from '@/lib/supabase/browser';
import { dateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { traffic } from '@/lib/analytics';

type Numbers={taken:number[];blocked:number[];mine:number|null};
type Receipt={number:number;public_id:string;created_at:string};
const messages:Record<string,string>={NUMBER_TAKEN:'다른 참여자가 먼저 선택했습니다.',ALREADY_ENTERED:'이미 응모하셨습니다.',FULL:'응모 정원이 찼습니다.',
  CLOSED:'응모가 마감되었습니다.',UNAVAILABLE:'선택할 수 없는 번호입니다.',RATE_LIMIT:'잠시 기다렸다가 다시 시도해 주세요.',
  TURNSTILE:'보안 확인에 실패했습니다. 다시 시도해 주세요.',ACCOUNT_REQUIRED:'이메일 인증과 로그인이 필요합니다.'};

export function NumberGrid({eventId,total,initial,canEnter,siteKey}:{eventId:string;total:number;initial:Numbers;canEnter:boolean;siteKey:string}) {
  const [numbers,setNumbers]=useState(initial);
  const [selected,setSelected]=useState<number>();
  const [page,setPage]=useState(0);
  const [query,setQuery]=useState('');
  const [token,setToken]=useState('');
  const [notice,setNotice]=useState('');
  const [suggestions,setSuggestions]=useState<number[]>([]);
  const [receipt,setReceipt]=useState<Receipt>();
  const [busy,setBusy]=useState(false);
  const widget=useRef<TurnstileInstance>(null);
  const taken=useMemo(()=>new Set(numbers.taken),[numbers.taken]);
  const blocked=useMemo(()=>new Set(numbers.blocked),[numbers.blocked]);
  const free=useMemo(()=>Array.from({length:total},(_,i)=>i+1).filter(n=>!taken.has(n)&&!blocked.has(n)),[total,taken,blocked]);
  const pageCount=Math.ceil(total/200);
  const endpoint='/api/entries/'+eventId;
  useEffect(()=>{
    const db=browserDb();
    if (!db) return;
    let stopped=false;
    const refresh=()=>fetch(endpoint,{cache:'no-store'}).then(async response=>{
      if (response.ok && !stopped) {
        const payload:Numbers=await response.json();
        if (!stopped) setNumbers(current=>({...payload,taken:[...new Set([...current.taken,...payload.taken])]}));
      }
    }).catch(()=>{ if (!stopped) setNotice('인터넷 연결이 끊겼습니다. 연결 후 다시 시도해 주세요.'); });
    const channel=db.channel('event:'+eventId,{config:{private:true}}).on('broadcast',{event:'entry'},({payload})=>{
      const number=payload.number;
      if (Number.isInteger(number)&&number>=1&&number<=total) setNumbers(current=>({...current,taken:[...new Set([...current.taken,number])]}));
    }).subscribe(status=>{if(status==='SUBSCRIBED') void refresh();});
    window.addEventListener('online',refresh);
    return ()=>{stopped=true;window.removeEventListener('online',refresh);void db.removeChannel(channel);};
  },[eventId,total,endpoint]);

  function select(number:number) { setSelected(number);setPage(Math.floor((number-1)/200)); }
  async function submit() {
    if (!selected||!token||busy||taken.has(selected)) return;
    setBusy(true);setNotice('');setSuggestions([]);
    try {
      let attribution;
      try { attribution=traffic.safeParse(JSON.parse(sessionStorage.getItem('event-source:'+eventId)??'null')).data; } catch {}
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number:selected,token,...attribution})});
      const result=await response.json();
      if (!response.ok) {
        setNotice(messages[result.error]??'응모를 완료하지 못했습니다.');
        if (result.error==='NUMBER_TAKEN') {
          setSuggestions(result.suggestions??[]);
          setNumbers(current=>({...current,taken:[...new Set([...current.taken,selected])]}));
        }
        if (result.error==='ALREADY_ENTERED') {
          const snapshot=await fetch(endpoint,{cache:'no-store'});
          if (snapshot.ok) setNumbers(await snapshot.json());
        }
        return;
      }
      setReceipt(result);
      setNumbers(current=>({...current,mine:result.number,taken:[...new Set([...current.taken,result.number])]}));
      setNotice('응모를 완료했습니다.');
    } catch {setNotice('연결을 확인해 주세요. 이미 제출한 응모는 내 응모 내역에서 확인할 수 있습니다.');}
    finally {setBusy(false);setToken('');widget.current?.reset();}
  }

  const numberList=query.length?free.filter(n=>String(n).includes(query)).slice(0,200):Array.from({length:Math.min(200,total-page*200)},(_,i)=>page*200+i+1);
  const enabled=canEnter&&!numbers.mine;
  return <section className="panel stack">
    <div className="inline number-legend"><span>○ 선택 가능</span><span>● 선택 중</span><span>✓ 응모 완료</span><span className="mine-label">✓ 내 응모</span><span><Lock size={14}/> 제외 번호</span></div>
    {numbers.mine&&<p className="notice">내 응모 번호 <strong>{numbers.mine}</strong></p>}
    <div className="inline"><label>빈 번호 검색<input type="search" inputMode="numeric" value={query} onChange={e=>setQuery(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
      <button className="secondary" disabled={!enabled||!free.length} onClick={()=>{setQuery('');select(free[Math.floor(Math.random()*free.length)]);}}><Shuffle size={18}/>무작위 선택</button></div>
    <p role="status">{notice}</p>
    {suggestions.length>0&&<div className="inline">인근 빈 번호 {suggestions.map(n=><button className="ghost" key={n} onClick={()=>{setQuery('');select(n);}}>{n}</button>)}</div>}
    <div className="number-grid" aria-label="응모 번호">{numberList.map(n=>{
      const isMine=n===numbers.mine;
      const isBlocked=blocked.has(n);
      const isTaken=taken.has(n);
      const state=isMine?'mine':isBlocked?'blocked':isTaken?'taken':n===selected?'selected':'available';
      return <button key={n} className={'number '+state} aria-label={n+'번 '+({mine:'내 응모',blocked:'선택 불가',taken:'응모 완료',selected:'선택 중',available:'선택 가능'}[state])}
        aria-pressed={n===selected&&!isTaken} disabled={!enabled||isBlocked||isTaken} onClick={()=>select(n)}>{n}{isBlocked?<Lock size={12}/>:isTaken?<Check size={12}/>:null}</button>;
    })}</div>
    {!numberList.length&&<p>검색 조건에 맞는 빈 번호가 없습니다.</p>}
    {!query&&pageCount>1&&<div className="inline"><button className="ghost" disabled={page===0} onClick={()=>setPage(p=>p-1)}>이전</button><span>{page+1} / {pageCount}</span>
      <button className="ghost" disabled={page===pageCount-1} onClick={()=>setPage(p=>p+1)}>다음</button></div>}
    {enabled&&(siteKey?<><Turnstile ref={widget} siteKey={siteKey} onSuccess={setToken} onExpire={()=>setToken('')} onError={()=>setToken('')} options={{action:'entry'}}/>
      <Button disabled={!selected||!token||taken.has(selected)||busy} onClick={submit}>{busy?'응모 처리 중':selected?selected+'번 무료 응모 확정':'번호를 골라 주세요'}</Button></>:<p role="alert">응모 보안 확인 설정이 필요합니다.</p>)}
    {receipt&&<div className="notice"><strong>응모 영수증</strong><p>번호 {receipt.number} · {dateTime(receipt.created_at)}</p><code>{receipt.public_id}</code></div>}
  </section>;
}

