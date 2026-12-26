---
name: contracts-design
description: 로그·프리셋·장비 설정의 저장 형식, 공유 타입, Worker 메시지 또는 디자인 토큰을 변경할 때 사용한다.
---

변경할 데이터의 생산자와 소비자를 짝지어 단위, 누락값, 구버전 처리를 확인한다. 해당 행만 사용한다.

| 대상 | 확인 경로와 기준 |
|---|---|
| 측광 기록 | src/App.tsx의 record와 src/state/useMeterLog.ts. 측정 당시 설정으로 기존 행만 보정한다. 삭제·한도 초과로 사라진 행은 다시 만들지 않는다. |
| 설정·프리셋 | src/state/appState.tsx의 저장·적용과 src/state/presets.ts, src/lib/gear.ts의 복원. 이전 형식과 저장소 오류를 구분하고 읽기 실패가 기존 값을 덮어쓰지 않게 한다. |
| 영상 분석 | src/lib/camera.ts와 src/workers/luminance.worker.ts의 실제 송수신 값을 대조한다. 누락된 결과를 밝기 0으로 해석하지 않는다. |
| 화면 토큰 | src/tokens.ts와 src/index.css에서 실제 사용하는 값과 양쪽 테마를 확인한다. |
