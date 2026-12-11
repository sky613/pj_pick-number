import Link from 'next/link';
import { requireUser } from '@/lib/supabase/server';
import { dateTime } from '@/lib/format';
import { readNotification } from '@/lib/user-actions';

export default async function Notifications() {
  const {client}=await requireUser();
  const {data}=await client.from('notifications').select('id,title,href,read_at,created_at').order('created_at',{ascending:false}).limit(100);
  return <><h1>알림</h1><section className="panel stack">{data?.length?data.map(row=><article key={row.id} className="record">
    <strong>{row.href?<Link href={row.href}>{row.title}</Link>:row.title}</strong><span>{dateTime(row.created_at)} · {row.read_at?'확인 완료':'새 알림'}</span>
    {!row.read_at&&<form action={readNotification}><input type="hidden" name="id" value={row.id}/><button className="ghost">읽음 표시</button></form>}
  </article>):<p>아직 알림이 없습니다.</p>}</section></>;
}

