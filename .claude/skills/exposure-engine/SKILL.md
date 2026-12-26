---
name: exposure-engine
description: 상대 측광과 세션 기준, 존 배치, 장비 눈금, ND, 벌브 또는 스폿 좌표의 계산을 변경할 때 사용한다.
---

- 카메라는 src/components/CameraPreview/CameraPreview.tsx에서 Live, 고정, 비교, 종료 중 해당 전환을 추적한다. 브라우저의 자동 노출 정보와 사용자가 설정한 필름 ISO를 구분한다.
- 좌표는 src/lib/geometry.ts와 src/lib/camera.ts에서 실제로 읽는 영역을 대조한다. 라이브의 잘린 가장자리와 정지 영상의 여백을 구분한다.
- 계산은 src/lib/exposure-engine.ts와 src/App.tsx에서 EV100부터 조합 EV까지 추적한다. EC와 존 배치는 둘 중 하나만, ND는 한 번만 적용한다.
- 장비는 src/lib/gear.ts의 허용 눈금에서 시작한다. 고정 축을 바꾸면 반대 축에서 가장 가까운 노출을 찾는다. 추천 순위로 장비 한계를 완화하지 않는다. 필름 지수는 타이머에만 적용한다.
