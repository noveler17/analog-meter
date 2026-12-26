---
name: integration-verify
description: 측정부터 표시까지 여러 모듈에 걸친 변경이나 회귀를 검증할 때 사용한다.
---

1. 변경된 경계만 양쪽에서 확인한다. 카메라는 src/lib/camera.ts와 Worker, 설정은 저장값과 실제 다이얼, 노출은 EV와 추천 조합을 비교한다.
2. 계산과 좌표는 pnpm test로 검증한다. 측정·UI 변경은 pnpm test:ui로 WebKit에서 재현한다. 브라우저가 없으면 pnpm exec playwright install webkit으로 준비한다. 테스트가 실패한 경우에만 tests/meter.mjs의 해당 시나리오를 확인한다.
3. 실제 센서 정확도와 모바일 권한 동작은 모의 영상 검사와 구분한다. 배포 변경은 pwa-scaffold의 경로와 캐시 검사를 추가한다.
4. 실패하면 재현 조건과 관측값을 기록하고 수정 후 같은 조건을 반복한다. 새 회귀는 기존 검사에 추가하고 별도 보고서는 요청 시에만 작성한다.
