---
name: integration-verify
description: 촬영 상태 전환, 저장소 동기화와 모듈 간 회귀를 검증할 때 사용한다.
---

- 계산·장비·프리셋 경계는 tests/*.test.mjs, 사용자 동선은 tests/meter.mjs에 둔다. 같은 결함의 재현 절차를 문서로 복제하지 않는다.
- 동선 검사는 변경 전 상태에서 시작해 실패나 취소 후 다음 정상 조작까지 확인한다. 비동기 동작은 완료 신호를 기다리고, 저장 결과는 새로고침 또는 독립된 탭에서도 확인한다.
- WebKit 단일 사례는 pnpm exec node --test --test-name-pattern="이름 일부" tests/meter.mjs로 실행한다. 브라우저가 없으면 pnpm exec playwright install webkit을 사용한다.
- 실시간 갱신은 고정과 분리해 본다. 신뢰할 수 있는 값이 사라진 뒤 재측정하는 경우와 기존 고정을 검토하는 경우를 구분한다. 자동화한 영상은 실기기 검증 목록에 넣지 않는다.
