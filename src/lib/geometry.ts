export const SPOT_FRACTION = 0.05

export type Point = { x: number; y: number }

// Coordinates are normalized to the full source frame, excluding display margins.
export function sampleRect(
  w: number,
  h: number,
  zoom: number,
  spot?: Point,
  aspect = w / h,
) {
  const size = Math.min(w, h) * SPOT_FRACTION
  const width = spot ? size : Math.min(w, h * aspect) / zoom
  const height = spot ? size : Math.min(h, w / aspect) / zoom
  const cx = (spot?.x ?? 0.5) * w
  const cy = (spot?.y ?? 0.5) * h
  const x = Math.max(0, cx - width / 2)
  const y = Math.max(0, cy - height / 2)
  return {
    x,
    y,
    width: Math.min(w, cx + width / 2) - x,
    height: Math.min(h, cy + height / 2) - y,
  }
}

// Approximate the visible diagonal from a full 4:3 phone frame. A wide video
// stream may already be cropped before the user selects a 3:2 film frame.
export function filmFrame(mainMm: number, ratio: number, aspect: number, requestedMm: number) {
  const [width, height] = ratio >= 1 ? [4, 3] : [3, 4]
  const source = sampleRect(width, height, 1, undefined, ratio)
  const film = sampleRect(source.width, source.height, 1, undefined, aspect)
  const base = mainMm * 5 / Math.hypot(film.width, film.height)
  const minimum = Math.round(base)
  const mm = Math.max(minimum, requestedMm)
  return { minimum, mm, zoom: mm === minimum ? 1 : mm / base }
}
