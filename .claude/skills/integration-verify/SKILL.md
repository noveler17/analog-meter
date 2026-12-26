---
name: integration-verify
description: 여러 모듈에 걸친 회귀, 촬영 상태 전환, 저장소 동기화 또는 검증 결과의 범위를 확인할 때 사용한다.
---

- 계산은 tests/meter.test.mjs, 장비는 tests/gear.test.mjs, 복원은 tests/presets.test.mjs, 사용자 동선은 tests/meter.mjs에서 관련 사례만 찾는다.
- 실패한 화면 검사는 `pnpm exec node --test --test-name-pattern="이름 일부" tests/meter.mjs`로 재현한다. 비동기 작업은 화면이나 데이터의 완료 신호를 기다린다.
- 실패·취소 뒤 다음 정상 조작까지 확인한다. 저장 변경은 새로고침이나 같은 저장소를 공유하는 다른 탭에서 다시 읽는다. 환경별 실패는 해당 브라우저와 화면 크기에서 재검증한다.
- 모의 카메라는 흐름과 계산 검증에 사용한다. 실기기 측광 결과는 prd.md §7의 조건과 측정 근거가 있을 때만 보고한다.
