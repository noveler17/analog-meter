import { averageLuminance } from './exposure-engine'
import { sampleRect, type Point } from './geometry'

export async function startCamera(video: HTMLVideoElement, signal: AbortSignal, ended: () => void) {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error('Use HTTPS or localhost to access the camera.')
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  })
  const stop = () => {
    stream.getTracks().forEach((track) => track.stop())
    if (video.srcObject === stream) video.srcObject = null
  }
  if (signal.aborted) return stop()
  signal.addEventListener('abort', stop, { once: true })
  stream.getVideoTracks()[0].addEventListener('ended', ended, { signal })
  video.srcObject = stream
  try {
    await video.play()
  } catch (err) {
    stop()
    throw err
  }
}

// Keep the visible image for same-frame spot comparisons. Never persist pixels.
export function freezePreview(video: HTMLVideoElement) {
  if (video.readyState < 2 || video.paused || !video.clientWidth || !video.clientHeight)
    throw new Error('Camera interrupted.')
  const rect = sampleRect(video.videoWidth, video.videoHeight, video.clientWidth, video.clientHeight, 1)
  const frame = document.createElement('canvas')
  const scale = Math.min(1, 1280 / Math.max(rect.width, rect.height))
  frame.width = Math.max(1, Math.round(rect.width * scale))
  frame.height = Math.max(1, Math.round(rect.height * scale))
  const ctx = frame.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Cannot read frame.')
  ctx.drawImage(video, rect.x, rect.y, rect.width, rect.height, 0, 0, frame.width, frame.height)
  return frame
}

export function spotLight(frame: HTMLCanvasElement, spot: Point) {
  const { width, height } = frame
  const rect = sampleRect(width, height, width, height, 1, spot)
  const ctx = frame.getContext('2d')!
  return averageLuminance(ctx.getImageData(rect.x, rect.y, Math.max(1, rect.width), Math.max(1, rect.height)).data)
}

// Bound the live preview to a small thumbnail. Only full measurements start workers.
export async function capture(video: HTMLVideoElement, zoom: number, spot?: Point, live = false) {
  if (video.readyState < 2 || video.paused || !video.clientWidth || !video.clientHeight)
    throw new Error('Camera interrupted. Try again.')
  const rect = sampleRect(
    video.videoWidth,
    video.videoHeight,
    video.clientWidth,
    video.clientHeight,
    zoom,
    spot,
  )
  const ratio = Math.min(1, (live ? 64 : 640) / Math.max(rect.width, rect.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(rect.width * ratio))
  canvas.height = Math.max(1, Math.round(rect.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Cannot read camera image.')
  ctx.drawImage(video, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height)
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  if (live) return averageLuminance(data)
  let worker: Worker | undefined
  try {
    worker = new Worker(new URL('../workers/luminance.worker.ts', import.meta.url), {
      type: 'module',
    })
    const task = worker
    return await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(reject, 1500)
      task.onmessage = (e) => {
        clearTimeout(timer)
        resolve(e.data)
      }
      task.onerror = () => {
        clearTimeout(timer)
        reject()
      }
      task.postMessage(data)
    })
  } catch {
    return averageLuminance(data)
  } finally {
    worker?.terminate()
  }
}

// Some cameras expose changes to automatic exposure. Settings may lag video,
// so use them only to reject a stale reference, never to infer absolute EV.
export function exposureSettings(video: HTMLVideoElement) {
  const stream = video.srcObject as MediaStream | null
  const settings = stream?.getVideoTracks()[0]?.getSettings?.() as
    (MediaTrackSettings & { iso?: number; exposureTime?: number }) | undefined
  return [settings?.iso, settings?.exposureTime].map(v =>
    v && v > 0 && Number.isFinite(v) ? v : null)
}

export function changedExposure(before: (number | null)[], now: (number | null)[]) {
  return before.some((value, i) => {
    const current = now[i]
    if (value === null || current === null) return value !== current
    return Math.abs(Math.log2(current / value)) > 1 / 3
  })
}
