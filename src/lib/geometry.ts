export type Point = { x: number; y: number }

// Coordinates are normalized to the full source frame, excluding display margins.
export function sampleRect(
  w: number,
  h: number,
  zoom: number,
  spot?: Point,
  aspect = w / h,
) {
  const size = Math.min(w, h) * 0.05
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
