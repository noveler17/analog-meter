---
name: contracts-design
description: 공유 타입, Worker 메시지 또는 디자인 토큰의 계약 변경에 사용한다.
---

- src/types.ts에서 바꾸는 타입과 참조 지점을 찾는다. 송신과 수신을 함께 바꾸고 누락된 응답을 0으로 대체하지 않는다.
- 저장 형식 변경은 src/state/appState.tsx의 저장 경로와 src/state/presets.ts의 구버전 복원을 대조한다.
- 시각 토큰은 src/tokens.ts와 src/index.css의 대응 항목 및 양쪽 테마를 비교한다.
- 실제 소비 경로에서 단위, 범위, 선택 필드를 확인한다.
