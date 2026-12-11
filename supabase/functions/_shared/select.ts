import { createHash,createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';

export type Candidate={public_id:string;number:number};
export type DrawInput={seed:string;commitment:string;round:number;listHash:string;candidates:Candidate[];winnerCount:number;alternateCount:number};
export const sha256=(data:string|Uint8Array)=>createHash('sha256').update(data).digest('hex');
const hmac=(key:Uint8Array,message:Uint8Array)=>createHmac('sha256',key).update(message).digest();

export function selectDraw(input:DrawInput,beacon:string) {
  if (![input.seed,input.commitment,input.listHash,beacon].every(value=>/^[0-9a-f]{64}$/.test(value)) ||
    !Number.isSafeInteger(input.winnerCount)||input.winnerCount<1||
    !Number.isSafeInteger(input.alternateCount)||input.alternateCount<0||input.alternateCount>input.winnerCount) throw new Error('Invalid draw input');
  const candidates=[...input.candidates].sort((a,b)=>a.public_id<b.public_id?-1:a.public_id>b.public_id?1:0);
  const ids=new Set<string>();
  const numbers=new Set<number>();
  for (const entry of candidates) {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(entry.public_id)||!Number.isInteger(entry.number)||entry.number<1||ids.has(entry.public_id)||numbers.has(entry.number)) throw new Error('Invalid candidate list');
    ids.add(entry.public_id);
    numbers.add(entry.number);
  }
  const listHash=sha256(candidates.map(row=>row.public_id+':'+row.number).join('\n'));
  if (listHash!==input.listHash || sha256(Buffer.from(input.seed,'hex'))!==input.commitment) throw new Error('Hash mismatch');
  const key=hmac(Buffer.from(input.seed,'hex'),Buffer.concat([Buffer.from(beacon,'hex'),Buffer.from(listHash,'hex')]));
  let block=Buffer.alloc(0);
  let offset=0;
  let counter=0;
  function nextUint32() {
    if (offset===block.length) {
      const message=Buffer.alloc(4);
      message.writeUInt32BE(counter++);
      block=Buffer.from(hmac(key,message));
      offset=0;
    }
    const value=block.readUInt32BE(offset);
    offset+=4;
    return value;
  }
  const count=Math.min(candidates.length,input.winnerCount+input.alternateCount);
  for (let i=0;i<count;i++) {
    const size=candidates.length-i;
    const limit=2**32-(2**32%size);
    let sample=nextUint32();
    while (sample>=limit) sample=nextUint32();
    const j=i+sample%size;
    [candidates[i],candidates[j]]=[candidates[j],candidates[i]];
  }
  const orderedIds=candidates.slice(0,count).map(row=>row.public_id);
  return {orderedIds,resultHash:sha256(orderedIds.join('\n'))};
}

