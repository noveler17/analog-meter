// AnalogMeter — Shared Type Contracts

// ---------------------------------------------------------------------------
// 1. Scalar aliases — 의미 있는 이름으로 number를 재포장하여 가독성 확보
// ---------------------------------------------------------------------------

/** ISO 감도 값. 25 ~ 12800+. 1/3 스탑 단위 스냅. */
export type ISO = number

/** 노출 보정값 (EV 단위). -3.0 ~ +3.0. 1/3 스탑 단위 스냅. */
export type EC = number

/** 조리개 f-number. 1.2 ~ 22. 1/3 스탑 시리즈에서 선택. */
export type FStop = number

/** 셔터 스피드(초 단위). 30s ~ 1/8000s = 30 ~ 0.000125. */
export type ShutterSpeed = number

/** EV(Exposure Value). ISO/EC 보정이 반영된 절대 노출 값. */
export type EV = number

/** 35mm 환산 줌 배율. 1.0 ~ 5.0. (Worker/카메라 트랙 내부용 어댑터 단위) */
export type FocalZoom = number

/** 35mm 환산 초점 거리(mm). 다이얼/사용자 노출 단위. */
export type FocalLength35mm = number

// ---------------------------------------------------------------------------
// 2. Zone System
// ---------------------------------------------------------------------------

/** Ansel Adams Zone System: 0(순흑) ~ X(순백). */
export type ZoneIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

/** ZoneIndex 별칭 — engine-engineer/ui-engineer 양쪽에서 의미적으로 사용. */
export type Zone = ZoneIndex

/** 로마자 표기 매핑 (UI 라벨링용). */
export const ZONE_ROMAN: Record<ZoneIndex, string> = {
  0: '0',
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
  7: 'VII',
  8: 'VIII',
  9: 'IX',
  10: 'X',
}

export interface ZoneReading {
  zone: ZoneIndex
  ev: EV
  /** 0-1 정규화된 평균 루미넌스. */
  luminance: number
}

// ---------------------------------------------------------------------------
// 4. Device Database
// ---------------------------------------------------------------------------

export interface CameraLens {
  /** 35mm 환산 초점 거리(mm). */
  focalLength35mm: number
  /** 고정 최대 조리개 (f-number). */
  maxAperture: FStop
  /** 줌 배율 — 1.0(메인), 0.5(울트라와이드), 2.0/3.0/5.0(텔레). */
  zoomFactor: FocalZoom
  /** UI 라벨용 이름. ex) 'Main', 'Telephoto 5x'. */
  label: string
}

export interface Device {
  /** 'iphone-16-pro', 'galaxy-s26-ultra' 등 슬러그. */
  id: string
  brand: 'apple' | 'samsung'
  model: string
  /** 사용 가능한 모든 렌즈. */
  lenses: CameraLens[]
  /** 센서 사이즈 (이미지 서클 직경, mm). 노출 계산엔 직접 사용하지 않으나 메타로 보관. */
  sensorSizeMm?: number
}

// ---------------------------------------------------------------------------
// 5. Exposure Combinations
// ---------------------------------------------------------------------------

export interface ComboPair {
  /** f-number. ex) 1.4, 2.8, 5.6. */
  aperture: FStop
  /** 셔터 스피드 (초). ex) 0.5, 0.001 = 1/1000s. */
  shutterSpeed: ShutterSpeed
  /** 표시용 셔터 라벨. ex) '1/1000', '2"'. */
  shutterLabel: string
  /** 표시용 조리개 라벨. ex) 'f/2.8'. */
  apertureLabel: string
}

/** 사용자가 지정하는 우선순위 F 범위. [minF, maxF]. */
export type FRange = [FStop, FStop]

/** 사용자가 지정하는 우선순위 SS 범위 (초 단위). [minSS, maxSS]. */
export type SSRange = [ShutterSpeed, ShutterSpeed]

export interface ComboPairHighlighted extends ComboPair {
  /** F 우선순위 범위 만족 여부. */
  matchF: boolean
  /** SS 우선순위 범위 만족 여부. */
  matchSS: boolean
}

// 6. Presets
// ---------------------------------------------------------------------------

export interface Preset {
  /** Omitted in earlier presets. Loading never requests camera permission. */
  zoneSysEnabled?: boolean
  selectedZone?: ZoneIndex
  gear?: import('./lib/gear').Gear
  id: string
  name: string
  iso: ISO
  expiry?: string
  manualEI?: number
  ec: EC
  /** 35mm 환산 초점 거리. v2부터 정식 필드. */
  focalLength35mm: FocalLength35mm
  /** Legacy: 구버전 저장본 호환용. 새 저장에는 채우지 않는다. */
  focalZoom?: FocalZoom
  priorityF: FRange | null
  prioritySS: SSRange | null
  /** Date.now() 기준 저장 시각. */
  savedAt: number
}
