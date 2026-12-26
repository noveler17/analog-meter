// AnalogMeter — Pure exposure / EV / zone / combo math.
// 이 파일은 사이드 이펙트 없는 순수 함수만 포함한다 (Worker · main 양쪽 import 가능).

import { scales, standardGear, type Gear } from './gear.ts'
import { ISO_VALUES, EC_VALUES, SHUTTER_VALUES } from '../tokens.ts'
import type {
  ComboPair,
  ComboPairHighlighted,
  EC,
  EV,
  FRange,
  FStop,
  ISO,
  SSRange,
  ShutterSpeed,
  ZoneIndex,
} from '../types'

// ---------------------------------------------------------------------------
// Relative preview stops. Absolute EV requires a matching external reading.
export function previewStops(linear: number): number {
  return Math.log2(linear / 0.18)
}

export function formatRelativeLight(stops: number) {
  const rounded = Number(stops.toFixed(1))
  return (rounded > 0 ? '+' : '') + rounded.toFixed(1) + ' stops vs 18%'
}

export function clipping(light: number) {
  if (!Number.isFinite(light) || light < 0.0005) return 'Too dark to read'
  return light > 0.99 ? 'Highlights clipped' : ''
}

export function exposureEV(ev100: EV, iso: ISO, ec: EC, zone?: ZoneIndex): EV {
  const correction = zone === undefined ? Math.round(ec * 3) / 3 : zone - 5
  return ev100 + Math.log2(iso / 100) - correction
}

/** 두 EV(spot vs metered)로 Zone 분류 — Spot Meter 용. */
export function classifyZoneByEV(spotEV: EV, meteredEV: EV): ZoneIndex {
  const diff = Math.round(spotEV - meteredEV)
  return clampZone(5 + diff)
}

function clampZone(z: number): ZoneIndex {
  if (z < 0) return 0
  if (z > 10) return 10
  return z as ZoneIndex
}

// ---------------------------------------------------------------------------
// 3. 1/3 스탑 스냅 헬퍼
// ---------------------------------------------------------------------------

/** 임의 값을 시리즈 중 가장 가까운 값으로 스냅. */
export function snapToStop<T extends number>(value: number, stops: readonly T[]): T {
  let best = stops[0]
  let bestDist = Math.abs(value - best)
  for (let i = 1; i < stops.length; i++) {
    const d = Math.abs(value - stops[i])
    if (d < bestDist) {
      best = stops[i]
      bestDist = d
    }
  }
  return best
}

export const snapISO = (v: number): ISO => snapToStop(v, ISO_VALUES)
export const snapEC = (v: number): EC => snapToStop(v, EC_VALUES)
function closestStop(value: number, stops: readonly number[]) {
  return stops.reduce((best, stop) =>
    Math.abs(Math.log2(stop / value)) < Math.abs(Math.log2(best / value)) ? stop : best)
}

export const snapShutter = (v: number) => closestStop(v, SHUTTER_VALUES)

// ---------------------------------------------------------------------------
// 4. 포맷터
// ---------------------------------------------------------------------------

export function formatAperture(f: FStop): string {
  // 정수 (8, 11, 16) 는 소수점 없이, 그 외는 1자리.
  if (Number.isInteger(f)) return `f/${f.toFixed(0)}`
  return `f/${f.toFixed(1)}`
}

export function formatShutter(t: ShutterSpeed): string {
  if (t > 0.25) {
    // 1/4초 초과 → '2"', '0.6"' 표기
    if (Number.isInteger(t)) return `${t.toFixed(0)}"`
    return `${t.toFixed(1)}"`
  }
  // 분수 표기. 토큰의 1/N 로부터 round 한다.
  const denom = Math.round(1 / t)
  return `1/${denom}`
}

// ---------------------------------------------------------------------------
// 5. EV ↔ ComboPair 생성
// ---------------------------------------------------------------------------

// Generate one pair per selectable stop on the held axis. A marked stop
// may lie up to half a division outside the theoretical range.
export function generateCombos(ev: EV, gear: Gear = standardGear): ComboPair[] {
  if (!Number.isFinite(ev)) return []
  const scale = scales(gear.divisions)
  const fs = scale.apertures.filter(f => f >= gear.wide && f <= gear.narrow)
  const times = scale.times.filter(t => t >= gear.fastest && t <= gear.slowest)
  if (!fs.length || !times.length) return []
  const half = 2 ** (0.5 / gear.divisions)
  const power = 2 ** ev
  const pairs: ComboPair[] = []
  const add = (aperture: number, shutterSpeed: number, bulb = false) => {
    pairs.push({
      aperture, shutterSpeed, apertureLabel: formatAperture(aperture),
      shutterLabel: (bulb ? 'B ' : '') + formatShutter(shutterSpeed),
    })
  }
  if (gear.hold === 'shutter') {
    for (const t of times) {
      const ideal = t * power
      if (ideal < gear.wide ** 2 / half || ideal > gear.narrow ** 2 * half) continue
      add(closestStop(Math.sqrt(ideal), fs), t)
    }
  } else {
    for (const f of fs) {
      const ideal = f ** 2 / power
      if (ideal < gear.fastest / half) continue
      if (ideal <= gear.slowest * half) add(f, closestStop(ideal, times))
      else if (gear.bulb && ideal >= 1 && ideal <= 86400) add(f, Math.round(ideal * 10) / 10, true)
    }
  }
  return pairs
}

// ---------------------------------------------------------------------------
// 6. 우선순위 하이라이트
// ---------------------------------------------------------------------------

function inRange(value: number, range: [number, number] | null): boolean {
  if (!range) return false
  const [lo, hi] = range[0] <= range[1] ? range : [range[1], range[0]]
  // 부동소수 오차 흡수.
  return value >= lo - 1e-6 && value <= hi + 1e-6
}

/**
 * 사용자가 지정한 F/SS 우선순위 범위를 각 ComboPair에 적용.
 *   PRD 2.2 — F만 OR SS만 만족 → 글씨 초록 / 둘 다 만족 → 테두리 초록.
 */
export function applyHighlight(
  pairs: ComboPair[],
  fRange: FRange | null,
  ssRange: SSRange | null,
): ComboPairHighlighted[] {
  return pairs.map((p) => ({
    ...p,
    matchF: inRange(p.aperture, fRange),
    matchSS: inRange(p.shutterSpeed, ssRange),
  }))
}

/**
 * 우선순위 매칭 스코어:
 *   3 = 조리개 + 셔터 모두 매칭 (최우선)
 *   2 = 셔터만 매칭 (셔터 스피드 > 조리개)
 *   1 = 조리개만 매칭
 *   0 = 매칭 없음
 * 동순위 내에서는 aperture 오름차순(작은 f-number 먼저).
 *   Array.prototype.sort 는 V8/JSC 에서 stable — 입력 순서가 보존된다.
 */
function priorityScore(p: ComboPairHighlighted): number {
  if (p.matchF && p.matchSS) return 3
  if (p.matchSS) return 2
  if (p.matchF) return 1
  return 0
}

export function sortByPriority(pairs: ComboPairHighlighted[]): ComboPairHighlighted[] {
  return [...pairs].sort((a, b) => priorityScore(b) - priorityScore(a) || a.aperture - b.aperture)
}

// ---------------------------------------------------------------------------
// Convert each channel before averaging. Canvas uses sRGB by default.
const linear = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})

export function averageLuminance(data: Uint8ClampedArray): number {
  let sum = 0
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.2126 * linear[data[i]] + 0.7152 * linear[data[i + 1]] + 0.0722 * linear[data[i + 2]]
  }
  return data.length ? (sum * 4) / data.length : 0
}

export function activePair<T extends ComboPair & { matchF?: boolean; matchSS?: boolean }>(
  pairs: T[], selection: number | null, hold: Gear['hold'] = 'aperture',
) {
  const best = pairs[0]
  return pairs.find(p => (hold === 'aperture' ? p.aperture : p.shutterSpeed) === selection) ??
    (best?.matchF || best?.matchSS ? best : pairs.find(p => p.aperture === 8) ?? best)
}
