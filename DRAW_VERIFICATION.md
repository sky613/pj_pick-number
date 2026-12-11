# 추첨 재현

1. 승인 시 CSPRNG 시드 32바이트를 Vault에 보관하고 SHA-256 커밋을 표시합니다.
2. 마감할 때 VALID 영수증을 UUID 오름차순으로 정렬합니다. `public_id:number` 문자열을 LF로 연결하고 마지막 LF 없이 해시합니다.
3. 종료 시각에 5분을 더한 시각 이상의 첫 drand quicknet 라운드를 사용합니다. Worker는 고정된 체인 해시와 공개 키로 비콘의 BLS 서명을 검증합니다.
4. 공개 비콘과 후보 해시를 각각 32바이트로 디코딩한 뒤 연결해 시드 기반 HMAC-SHA256을 계산합니다. 이 결과로 0부터 시작하는 big-endian 32비트 카운터를 HMAC합니다.
5. 각 블록의 big-endian 32비트 값을 기각 샘플링하고 부분 Fisher–Yates를 적용합니다. 결과 해시는 선정 순서대로 UUID를 LF로 연결해 SHA-256한 값입니다.
6. 결과 페이지에서 `proof.json`을 내려받아 `pnpm verify-draw proof.json`을 실행하면 후보 해시와 결과를 오프라인으로 재현합니다. 스크립트는 공개 서명의 SHA-256과 비콘 난수도 비교합니다. 서명 자체를 독립 검증하려면 공개 라운드와 서명을 공식 [drand 클라이언트](https://docs.drand.love/developer/clients/)로 대조하세요.

결과가 바뀌면 저장해 둔 공개 해시와 어긋나므로 변경 여부를 확인할 수 있습니다.

