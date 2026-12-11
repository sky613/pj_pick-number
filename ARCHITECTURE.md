# 아키텍처

| 구성 | 역할 |
| --- | --- |
| Next.js Server Components | 공개 이벤트, 기업·관리자·이용자 화면 |
| Server Actions 및 Route Handlers | Zod 검증, 인증 세션, 업로드 재인코딩, Turnstile 확인, CSV |
| Supabase Auth 및 RLS | 이메일 확인, TOTP, 기업별 권한, 최소 노출 |
| PostgreSQL RPC | 용량 예약, 이벤트 전이, 응모 확정, 배송, 감사 로그 |
| Realtime Broadcast | 공개 이벤트 채널의 번호 점유 알림 |
| pg_cron, Vault, pg_net | 상태 동기화, 후보 동결, Worker 호출, 수령 승계, 데이터 파기 |
| Edge Function | drand 서명 확인과 추첨 실행 |

응모 확정은 Route Handler가 검증된 계정과 번호를 전용 RPC에 전달합니다. RPC가 이벤트 행을 잠그고 서버 시각과 정원을 확인한 뒤 응모를 기록합니다. 점유 번호는 응모 행으로부터 계산합니다. 브라우저의 선택 상태는 로컬에만 존재합니다.

공개 브라우저와 서버 세션은 Publishable Key를 사용합니다. Service Role Key가 필요한 경로는 별도의 서버 전용 클라이언트를 생성합니다. 추첨 Worker는 고정된 라운드를 검증하며 결과와 수령 순번을 같은 DB 트랜잭션에서 기록합니다.

