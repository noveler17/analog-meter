---
name: exposure-engine
description: 노출 수식, 스폿 좌표, 카메라 세션 또는 기기 보정을 수정할 때 사용한다.
---

- 수식은 src/lib/exposure-engine.ts와 src/App.tsx의 exposureEV 호출을 대조한다. 같은 원시값에서 ISO 두 배는 +1 EV, EC +1은 −1 EV다. 존 모드에서는 EC를 제외하고 V를 기준으로 보정한다.
- 캡처는 src/lib/camera.ts와 src/workers/luminance.worker.ts만 먼저 읽는다. 세션 종료, 취소된 요청, 권한 거부, 재시도와 트랙 종료를 확인한다.
- 좌표 변경 시 src/lib/geometry.ts의 sampleRect와 CameraPreview의 cover 크롭을 가로와 세로 각각 확인한다. 중앙과 가장자리 밝기가 다른 장면으로 검증한다.
- 기기 변경 시 src/lib/devices.ts의 1배 환산값과 미지원 기기 대체값을 확인한다.
