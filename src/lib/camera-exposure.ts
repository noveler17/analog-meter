import { clipping } from './exposure-engine.ts'

// ISO and exposureTime are Image Capture settings. Some camera providers
// additionally report the active lens f-number. Never infer it from a UA.
export type TrackExposure = {
  iso?: number
  exposureTime?: number
  fNumber?: number
}

function positive(value?: number | null) {
  return value != null && Number.isFinite(value) && value > 0 ? value : null
}

export function cameraSettings(track?: TrackExposure) {
  const duration = positive(track?.exposureTime)
  return {
    iso: positive(track?.iso),
    // https://www.w3.org/TR/image-capture/ defines units of 100 microseconds.
    seconds: duration === null ? null : positive(duration / 10000),
    aperture: positive(track?.fNumber),
  }
}

type Settings = ReturnType<typeof cameraSettings>

export function withLens(settings: Settings, phoneAperture?: number | null): Settings {
  return { ...settings, aperture: settings.aperture ?? positive(phoneAperture) }
}

// The phone's exposure approximates its metered scene. Relate a spot or
// cropped frame to the visible average, without treating pixels as absolute EV.
export function estimateEV100({ iso, seconds, aperture }: Settings, light: number, average: number) {
  if (!iso || !seconds || !aperture || clipping(light) || clipping(average)) return null
  const ev = Math.log2(aperture ** 2 / seconds * 100 / iso) + Math.log2(light / average)
  return Number.isFinite(ev) ? ev : null
}

export function changedExposure(before: Settings, now: Settings) {
  if (before.aperture !== now.aperture) return true
  let total = 0
  for (const field of ['iso', 'seconds'] as const) {
    const a = before[field]
    const b = now[field]
    if (a === b) continue
    if (a === null || b === null) return true
    const delta = Math.log2(b / a)
    if (Math.abs(delta) > 1 / 3 + 1e-10) return true
    total += delta
  }
  return Math.abs(total) > 1 / 3 + 1e-10
}
