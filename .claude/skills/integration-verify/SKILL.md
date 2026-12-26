---
name: integration-verify
description: 측정부터 표시까지 여러 모듈에 걸친 변경이나 회귀를 검증할 때 사용한다.
---

변경한 경계만 추적한다. 기존 검사는 먼저 실행하고 실패하거나 사례를 추가할 때만 해당 테스트를 읽는다.

- 계산은 tests/meter.test.mjs, 프리셋 복원은 tests/presets.test.mjs에서 확인한다.
- WebKit 실패는 pnpm exec node --test --test-name-pattern="실패한 이름 일부" tests/meter.mjs로 재현한다. 브라우저가 없으면 pnpm exec playwright install webkit을 실행한다.
- 설치·캐시 변경은 pwa-scaffold에서 경로와 재접속 검사를 선택한다.
