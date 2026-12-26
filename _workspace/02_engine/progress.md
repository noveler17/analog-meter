# Engine — Progress

> **초기 구축 기록** · 이 문서의 지침과 검증 결과는 작성 당시 기준입니다. [현행 사양](../../prd.md) · [작업 지침](../../AGENTS.md)

- [x] contracts.md 읽고 EVResult 갭 발견 → types.ts + contracts.md 양쪽 보강
- [x] `src/lib/exposure-engine.ts` (순수 함수)
- [x] `src/lib/devices.ts` (iPhone 13~17 Pro/Max 포함, Galaxy S22~S26 + Ultra)
- [x] `src/workers/luminance.worker.ts` (OffscreenCanvas, 30fps throttle)
- [x] `src/lib/camera.ts` (getUserMedia + rVFC + transferable bitmap)
- [x] `pnpm build` 통과 (TypeScript strict + vite + PWA)
- [x] EV 손계산 검증 (mid-gray = EV 7.17, ISO/EC 가산 정확)
- [x] notes.md / worker-api.md 작성

## 완료 신호

- → ui-engineer: WorkerResult 가 EVResult-호환 (`pairs`, `iso`, `ec`, `priorityF`, `prioritySS`, `measuredAt` 포함). UI 는 그대로 store 에 보관 가능.
- → qa-inspector: module-complete: engine (notes.md / worker-api.md 참조).
