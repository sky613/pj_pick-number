# 배포 준비 가이드

이 저장소를 운영 환경에 적용하기 전에 별도 Supabase 프로젝트에서 설정과 마이그레이션 검토를 진행합니다. 샘플 데이터는 로컬에만 적용합니다.

## Supabase와 Vercel

- Supabase는 서울 리전을 선택하고 Auth Email 확인을 켭니다. Vercel Pro의 함수 리전은 `vercel.json`의 `icn1`을 사용합니다.
- Auth Site URL은 앱의 공식 HTTPS Origin으로 설정하고 `/auth/callback`을 허용합니다. 운영 SMTP, 도메인 인증, 메일 템플릿을 설정합니다. MFA TOTP를 활성화합니다.
- `.env.example`의 서버 전용 값은 Vercel 서버 환경 변수에 설정합니다. `NEXT_PUBLIC_SITE_URL`은 운영 Origin과 일치시킵니다. 운영에서는 실제 Turnstile 키를 사용합니다.
- Supabase Realtime에서 Database Broadcast와 private channel을 사용합니다. 읽기 Route Handler 및 일반 페이지에 Vercel Firewall Rate Limiting을 설정합니다. 트래픽과 NAT를 고려해 적용 한도를 결정합니다.
- 배포 빌드 전후 브라우저용 `.next/static` 및 소스맵에 비공개 키가 포함되지 않았는지 확인합니다. 검사는 키를 출력하지 않고 결과만 기록합니다.

## Vault 및 Worker

1. 관리자 SQL 세션 또는 Vault UI로 `shipping_key`에 충분한 엔트로피를 가진 길이 32자 이상의 암호화 키를 저장합니다.
2. `supabase functions deploy draw --no-verify-jwt`로 Edge Function을 배포합니다. Worker는 `DRAW_WORKER_TOKEN`의 Bearer 값으로 호출을 인증합니다.
3. Edge Function에 `DRAW_WORKER_TOKEN`을 저장하고, 동일한 값을 Vault의 `draw_worker_token`에 설정합니다. `draw_worker_url`에 이 Function의 HTTPS URL을 저장합니다.
4. `pg_cron`, Vault 및 `pg_net` 확장과 `pick-number-events`, `pick-number-maintenance` 작업을 확인합니다. Cron 실행 이력과 Worker 오류를 확인할 수 있도록 로그 모니터링을 설정합니다.

## 메일과 결제

가입 확인 메일은 Supabase Auth 설정을 사용합니다. 당첨 안내는 인앱 알림으로 기록합니다. 모의 결제만 DB에 쓰며, TEST 웹훅은 요청 검증용입니다.

