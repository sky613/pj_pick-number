import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { HttpCachingChain, HttpChainClient, fetchBeacon } from 'npm:drand-client@1.4.2';
import { selectDraw } from '../_shared/select.ts';

const chainHash='52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const publicKey='83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a';
const options={disableBeaconVerification:false,noCache:false,chainVerificationParams:{chainHash,publicKey}};
const beacons=new HttpChainClient(new HttpCachingChain('https://drand.cloudflare.com/'+chainHash,options),options);
const fallback=new HttpChainClient(new HttpCachingChain('https://api.drand.sh/'+chainHash,options),options);

Deno.serve(async request=>{
  const token=Deno.env.get('DRAW_WORKER_TOKEN');
  const authorization=request.headers.get('authorization')??'';
  const expected=Buffer.from('Bearer '+token);
  const supplied=Buffer.from(authorization);
  if (request.method!=='POST'||!token||supplied.length!==expected.length||!timingSafeEqual(supplied,expected))
    return new Response(null,{status:403});
  const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const {data:jobs,error}=await client.rpc('draw_queue');
  if (error) return new Response(null,{status:503});
  let processed=0;
  for (const {event_id,beacon_round} of jobs??[]) {
    try {
      const beacon=await fetchBeacon(beacons,Number(beacon_round)).catch(()=>fetchBeacon(fallback,Number(beacon_round)));
      if (beacon.round!==Number(beacon_round)) throw new Error('Invalid round');
      const {data:input,error:inputError}=await client.rpc('draw_input',{p_event:event_id});
      if (inputError) throw inputError;
      if (!input) continue;
      let result;
      try { result=selectDraw(input,beacon.randomness); }
      catch {
        await client.rpc('fail_draw',{p_event:event_id});
        continue;
      }
      const published=await client.rpc('publish_draw',{p_event:event_id,p_round:beacon.round,p_beacon:beacon.randomness,p_signature:beacon.signature,
        p_ids:result.orderedIds,p_hash:result.resultHash});
      if (published.error) throw published.error;
      processed++;
    } catch { console.warn('draw_job_retry',event_id); }
  }
  return Response.json({processed});
});

