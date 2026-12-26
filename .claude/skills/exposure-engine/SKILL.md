---
name: exposure-engine
description: 측광, 장비 눈금, 노출 조합, 카메라 세션과 스폿 좌표를 수정할 때 사용한다.
---

- src/lib/exposure-engine.ts와 src/lib/gear.ts를 기준으로 화면과 로그의 계산 경로를 대조한다. ISO, EC 또는 존 배치, 필터 보정을 각각 한 번만 적용한다.
- 장비의 물리적 한계와 추천 우선순위를 구분한다. 고정한 축의 눈금과 반대 축의 반올림 오차를 확인한다.
- 영상은 src/lib/camera.ts와 src/lib/geometry.ts에서 실제로 읽은 영역을 추적한다. 라이브의 잘린 영역과 정지 영상의 여백을 구분한다. 기준계 없는 영상에 절대 EV를 부여하지 않는다.
