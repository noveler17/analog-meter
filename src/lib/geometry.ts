export type Point = { x: number; y: number }

// Coordinates are normalized to the visible preview, including object-fit: cover.
export function sampleRect(
  w: number,
  h: number,
  viewW: number,
  viewH: number,
  zoom: number,
  spot?: Point,
) {
  const scale = Math.max(viewW / w, viewH / h)
  const vw = viewW / scale
  const vh = viewH / scale
  const size = Math.min(vw, vh) * 0.05
  const width = spot ? size : vw / zoom
  const height = spot ? size : vh / zoom
  const cx = w / 2 + ((spot?.x ?? 0.5) - 0.5) * vw
  const cy = h / 2 + ((spot?.y ?? 0.5) - 0.5) * vh
  const x = Math.max((w - vw) / 2, cx - width / 2)
  const y = Math.max((h - vh) / 2, cy - height / 2)
  return {
    x,
    y,
    width: Math.min((w + vw) / 2, cx + width / 2) - x,
    height: Math.min((h + vh) / 2, cy + height / 2) - y,
  }
}
