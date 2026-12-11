# 데이터베이스

`supabase/migrations/`에 스키마, SQL 함수, RLS, 트리거 및 예약 작업이 있습니다.

```mermaid
erDiagram
  PROFILES ||--o{ BUSINESS_MEMBERS : joins
  BUSINESSES ||--o{ BUSINESS_MEMBERS : manages
  BUSINESSES ||--|| SUBSCRIPTIONS : holds
  PLANS ||--o{ SUBSCRIPTIONS : defines
  BUSINESSES ||--o{ BRANDS : owns
  BRANDS ||--o{ EVENTS : presents
  PRODUCTS ||--o{ EVENTS : describes
  EVENTS ||--o{ EVENT_ENTRIES : receives
  PROFILES ||--o{ EVENT_ENTRIES : submits
  EVENTS ||--o| EVENT_SNAPSHOTS : freezes
  EVENTS ||--o| DRAW_COMMITMENTS : commits
  EVENTS ||--o{ DRAW_CANDIDATES : hashes
  EVENTS ||--o| DRAW_RESULTS : selects
  EVENT_ENTRIES ||--o| WINNER_CLAIMS : qualifies
  WINNER_CLAIMS ||--o| SHIPMENTS : fulfills
  EVENTS ||--o{ USAGE_RECORDS : reserves
```

- `event_entries`는 이벤트 내 사용자와 번호에 각각 유일 제약을 적용합니다. 공개 영수증 UUID도 유일합니다.
- 이벤트 일정 및 정원에 CHECK를 적용합니다. 기업과 브랜드·상품의 일치는 복합 FK로 확인됩니다.
- 이벤트 상태와 예약은 RPC를 통해 변경됩니다. 요금제 용량은 구독 행 잠금 아래 합산됩니다.
- 당첨 결과는 이벤트당 한 행입니다. 후보, 스냅샷, 결과 및 감사 로그는 추가 전용이며, 커밋에는 후보 목록을 동결할 때 한 번 값을 추가합니다.
- `business_payments.mode`는 TEST만 허용합니다. 결제와 응모는 독립됩니다.
- 운영 지표와 분석은 데모 이벤트와 해당 계정을 제외합니다. 플랜 마이그레이션 데이터는 기본 제품 설정으로 관리합니다.

