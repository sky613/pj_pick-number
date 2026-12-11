export const categories=['디지털','패션','뷰티','생활용품','식품','취미','기타'] as const;
export const requestTime = () => Date.now();
export const won = (value:number) => new Intl.NumberFormat('ko-KR').format(value)+'원';
export const dateTime = (value:string) => new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(new Date(value));
export const statusLabels:Record<string,string> = {
  DRAFT:'초안',PENDING_REVIEW:'검수 대기',REJECTED:'반려',SCHEDULED:'시작 예정',ACTIVE:'진행 중',CLOSED:'마감',
  DRAWING:'추첨 중',DRAWN:'당첨 발표',DRAW_FAILED:'추첨 실패',COMPLETED:'완료',SUSPENDED:'일시 중지',CANCELLED:'취소',
  APPROVED:'승인',PENDING:'대기',ACCEPTED:'수령 확정',DECLINED:'수령 포기',EXPIRED:'수령 기한 만료',PROMOTED:'예비 승계',
  PREPARING:'배송 준비',SHIPPED:'배송 중',DELIVERED:'배송 완료'
};
export const imageUrl = (path?:string) => !path ? undefined : path.startsWith('https://') || path.startsWith('/') ? path :
  process.env.NEXT_PUBLIC_SUPABASE_URL+'/storage/v1/object/public/product-images/'+path;

