import { estimateEV100 } from './camera-exposure'
import { averageLuminance } from './exposure-engine'
import { sampleRect, type Point } from './geometry'

export function supportsPhoto() {
  return typeof ImageCapture !== 'undefined' && typeof ImageCapture.prototype.takePhoto === 'function'
    && typeof createImageBitmap === 'function'
}

function luminance(frame: HTMLCanvasElement, zoom: number, spot?: Point, aspect?: number) {
  const area = sampleRect(frame.width, frame.height, zoom, spot, aspect)
  const ctx = frame.getContext('2d')!
  return averageLuminance(ctx.getImageData(area.x, area.y, Math.max(1, area.width), Math.max(1, area.height)).data)
}

async function readShot(track: MediaStreamTrack, previewRatio: number, zoom: number,
  spot: Point | undefined, aspect: number, cancelled: () => boolean) {
  // Request the still during the user gesture. Do not encode a video frame:
  // canvas exports lack the camera's original exposure metadata.
  const blob = await new ImageCapture(track).takePhoto({ fillLightMode: 'off' })
  if (cancelled() || !blob.size) return
  const { parse } = await import('exifr')
  const tags = await parse(blob, {
    pick: ['ISO', 'ExposureTime', 'FNumber', 'Flash'], translateValues: false, gps: false,
  })
  if (cancelled() || !tags || (tags.Flash & 1)) return
  // EXIF ExposureTime is in seconds, unlike the browser's track settings.
  const iso = tags.ISO
  const seconds = tags.ExposureTime
  const aperture = tags.FNumber
  if (![iso, seconds, aperture].every(n => Number.isFinite(n) && n > 0)) return
  const settings = { iso, seconds, aperture }
  const bitmap = await createImageBitmap(blob)
  try {
    if (cancelled()) return
    // The still often has a wider field of view than the preview. Align
    // normalized taps to the centered visible crop after EXIF orientation.
    const rect = sampleRect(bitmap.width, bitmap.height, 1, undefined, previewRatio)
    const scale = Math.min(1, 1280 / Math.max(rect.width, rect.height))
    const frame = document.createElement('canvas')
    frame.width = Math.round(rect.width * scale)
    frame.height = Math.round(rect.height * scale)
    const ctx = frame.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    ctx.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height, 0, 0, frame.width, frame.height)
    const light = luminance(frame, zoom, spot, aspect)
    const average = luminance(frame, 1)
    const estimate = estimateEV100(settings, light, average)
    return { settings, light, average, estimate, image: spot ? frame : undefined }
  } finally {
    bitmap.close()
  }
}

export async function meterPhoto(video: HTMLVideoElement, zoom: number, spot: Point | undefined,
  aspect: number, stale: () => boolean) {
  const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0]
  if (!track || !supportsPhoto()) return
  let finished = false
  let timer: number | undefined
  try {
    const shot = readShot(track, video.videoWidth / video.videoHeight, zoom, spot, aspect,
      () => finished || stale() || track.readyState !== 'live')
    return await Promise.race([shot, new Promise<undefined>(resolve => {
      timer = window.setTimeout(() => resolve(undefined), 3500)
    })])
  } catch {
    // Some browsers expose ImageCapture but reject stills for this track.
    return undefined
  } finally {
    finished = true
    clearTimeout(timer)
  }
}
