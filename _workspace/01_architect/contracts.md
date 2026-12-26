# Contracts — AnalogMeter Shared Types & Tokens

> **초기 구축 기록** · 이 문서의 지침과 검증 결과는 작성 당시 기준입니다. [현행 사양](../../prd.md) · [작업 지침](../../AGENTS.md)

> 본 문서는 `src/types.ts`와 `src/tokens.ts`의 인터페이스 카탈로그다.
> engine-engineer (Worker)와 ui-engineer (React)가 바인딩 참조로 사용한다.

---

## A. Scalar Aliases (`src/types.ts`)

각 도메인 값을 의미 있는 별칭으로 노출하여 함수 시그니처의 가독성을 높인다.

| Alias          | 베이스   | 도메인              | 사용처                                |
| -------------- | -------- | ------------------- | ------------------------------------- |
| `ISO`          | `number` | 25 ~ 25600          | ISO 다이얼, EV 보정                   |
| `EC`           | `number` | -3.0 ~ +3.0         | 노출 보정 다이얼, EV 보정             |
| `FStop`        | `number` | 1.2 ~ 22            | 조리개, ComboPair, 우선순위 F 범위    |
| `ShutterSpeed` | `number` | 1/8000 ~ 30 (sec)   | 셔터, ComboPair, 우선순위 SS 범위     |
| `EV`           | `number` | 임의 EV             | Worker 출력, 노출 계산                |
| `FocalZoom`    | `number` | 1.0 ~ 5.0           | Focal 다이얼, 가이드 박스 크기        |

---

## B. Zone System

### `ZoneIndex` (alias: `Zone`)
`0 | 1 | ... | 10` — Ansel Adams Zone System 0(순흑) ~ X(순백).
- engine-engineer: 루미넌스를 11단계로 분류할 때 사용.
- ui-engineer: ZoneBar, SpotMeter 색상 매핑 키.

### `ZONE_ROMAN`
`Record<ZoneIndex, string>` — UI 라벨링용 (`'III'`, `'VII'` 등).

### `ZoneReading`
- `zone: ZoneIndex` — 분류된 Zone.
- `ev: EV` — 해당 Zone의 EV.
- `luminance: number` — 0~1 정규화 평균 휘도.

---

## C. Worker Messages

메인 스레드가 현재 가이드 또는 스폿 영역을 긴 변 최대 640px로 추출한다.
측정마다 Worker에 RGBA 순서의 Uint8ClampedArray를 보내며 응답은 선형화한 상대 휘도(number)다.
Worker가 실패하면 같은 함수를 메인에서 실행한다. 카메라 종료, 영역 변경, 후속 요청 이후 도착한 응답은 무시한다.

## D. Device DB

### `CameraLens`
- `focalLength35mm: number` — 35mm 환산 mm.
- `maxAperture: FStop` — 고정 최대 조리개.
- `zoomFactor: FocalZoom` — 1.0(메인), 0.5(울트라와이드), 2/3/5 등.
- `label: string` — UI 라벨.

### `Device`
- `id, brand, model` — 기기 식별.
- `lenses: CameraLens[]` — 사용 가능한 모든 렌즈.
- `sensorSizeMm?: number` — 메타 정보.

> engine-engineer는 Device DB(JSON 또는 TS 모듈)를 `src/lib/devices.ts`로 작성하고 본 인터페이스를 따른다.

---

## E. Exposure & Combos

### `ComboPair`
한 쌍의 조리개+셔터 조합.
- `aperture: FStop`, `apertureLabel: string` (예: `'f/2.8'`).
- `shutterSpeed: ShutterSpeed`, `shutterLabel: string` (예: `'1/1000'`, `'2"'`).

### `FRange = [FStop, FStop]`, `SSRange = [ShutterSpeed, ShutterSpeed]`
사용자가 설정창에서 지정한 우선순위 범위.

### `ComboPairHighlighted extends ComboPair`
- `matchF: boolean` — F 범위 만족.
- `matchSS: boolean` — SS 범위 만족.

일치하는 값은 밑줄과 색상으로 구별한다. App에서 ISO, EC 또는 목표 Zone이 바뀔 때마다 원본 EV100으로부터 조합을 계산한다.

## F. Presets

### `Preset`
`SAVE PRESET`으로 저장된 슬롯.
- `id, name`.
- `iso, ec, focalLength35mm`.
- `priorityF, prioritySS`.
- `savedAt: number` — `Date.now()`.

> ui-engineer: localStorage에 직렬화. key = `analog-meter:presets`.

---

## G. App State

### `AppStateValue`
React Context에서 아래 설정을 관리한다.
- `iso, ec, focalLength35mm, device`.
- `priorityF, prioritySS`.
- `zoneSysEnabled: boolean` — Z-SYS 토글.
- `selectedZone, lastSelectedZone` — 목표 Zone과 다음 진입 시 복원할 Zone.
- `theme, presets` — 테마와 프리셋.
- 원본 측정값과 기준 오프셋은 CameraPreview 세션에서만 유지한다.

## H. Design Tokens (`src/tokens.ts`)

### Colors
- `BG_BLACK = '#000000'` — 단독 export.
- `CLOVER_GREEN = '#00FF41'` — 단독 export.
- `COLORS.{BG, GREEN, GREEN_DIM, GREEN_GLOW, WHITE, GRAY_900..GRAY_300, RED_WARN}`.

### Typography
- `TYPOGRAPHY.{FONT_MONO, FONT_SANS, SIZE_XS..SIZE_2XL}`.

### Spacing
- `TOUCH_TARGET_MIN = 44` — 단독 export.
- `SPACING.{TOUCH_TARGET, XS, SM, MD, LG, XL, XXL}`.

### Zones
- `ZONE_GRADIENT_STEPS` — 11단계 무채색 (`#000000` ~ `#FFFFFF`).
- `ZONES.{COLORS, BAR_MIN: 3, BAR_MAX: 7}` — Zone Bar는 III ~ VII 표시.

### Exposure 1/3-Stop Series
- `ISO_VALUES` — 25부터 25600까지.
- `EC_VALUES` — -3.0 ~ +3.0.
- `F_STOP_VALUES` — 1.2 ~ 22.
- `SHUTTER_VALUES` — 30s ~ 1/8000s.
- `FOCAL_ZOOM_MIN = 1.0`, `FOCAL_ZOOM_MAX = 5.0`.

### Performance
- `PERF.WORKER_INTERVAL_MS` — Worker 송신 주기 (33.3ms).
- `PERF.UI_THROTTLE_MS` — UI throttle (16.7ms).
