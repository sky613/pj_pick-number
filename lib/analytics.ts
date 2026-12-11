import { z } from 'zod';

export const trafficTag=z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/);
export const traffic=z.object({source:trafficTag.optional(),medium:trafficTag.optional(),campaign:trafficTag.optional()});
export type Traffic=z.infer<typeof traffic>;
export function trafficFromUrl(url:string):Traffic {
  const params=new URL(url).searchParams;
  const read=(name:string)=>{const tag=trafficTag.safeParse(params.get(name));return tag.success?tag.data:undefined;};
  return {source:read('utm_source'),medium:read('utm_medium'),campaign:read('utm_campaign')};
}

