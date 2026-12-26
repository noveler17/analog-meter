import { nativeExposure, startNativeCamera } from './native-camera'
import { cameraSettings, estimateEV100, type TrackExposure } from './camera-exposure'
import { averageLuminance } from './exposure-engine'
import { sampleRect, type Point } from './geometry'

export type Preview = HTMLVideoElement | HTMLCanvasElement

export function dimensions(video: Preview) {
  if (video instanceof HTMLCanvasElement) return [video.width, video.height]
  return [video.videoWidth, video.videoHeight]
}

function checkFrame(video: Preview) {
  if (!video.clientWidth || !video.clientHeight ||
    (video instanceof HTMLVideoElement && (video.readyState < 2 || video.paused))) {
    throw new Error('Camera interrupted.')
  }
}

export async function startCamera(video: Preview, signal: AbortSignal, ended: () => void, resize: () => void) {
  if (video instanceof HTMLCanvasElement) return startNativeCamera(video, signal, ended, resize)
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error('Use HTTPS or localhost to access the camera.')
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } },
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
export function freezePreview(video: Preview) {
  checkFrame(video)
  const [width, height] = dimensions(video)
  const rect = sampleRect(width, height, 1)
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
  const rect = sampleRect(width, height, 1, spot)
  const ctx = frame.getContext('2d')!
  return averageLuminance(ctx.getImageData(rect.x, rect.y, Math.max(1, rect.width), Math.max(1, rect.height)).data)
}

// Live reads are synchronous. Keep one cleared scratch surface per video.
const thumbnails = new WeakMap<Preview, HTMLCanvasElement>()

function surface(video: Preview, width: number, height: number, live: boolean) {
  const cached = live && thumbnails.get(video)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = live ? 64 : width
  canvas.height = live ? 64 : height
  if (live) thumbnails.set(video, canvas)
  return canvas
}

export async function capture(video: Preview, zoom: number, spot?: Point, live = false, aspect?: number) {
  checkFrame(video)
  const [sourceWidth, sourceHeight] = dimensions(video)
  const rect = sampleRect(sourceWidth, sourceHeight, zoom, spot, aspect)
  const ratio = Math.min(1, (live ? 64 : 640) / Math.max(rect.width, rect.height))
  const width = Math.max(1, Math.round(rect.width * ratio))
  const height = Math.max(1, Math.round(rect.height * ratio))
  const canvas = surface(video, width, height, live)
  const ctx = canvas.getContext('2d', { willReadFrequently: live })
  if (!ctx) throw new Error('Cannot read camera image.')
  let data: Uint8ClampedArray
  try {
    ctx.drawImage(video, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height)
    data = ctx.getImageData(0, 0, width, height).data
  } finally {
    if (live) ctx.clearRect(0, 0, width, height)
  }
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

export type ReadingSource = 'camera' | 'photo' | 'reference' | 'relative'
export type CameraReading = { heldId?: number; stops: number; ev: number | null; source: ReadingSource; live: boolean; needsAperture: boolean }

export function exposureSettings(video: Preview) {
  if (video instanceof HTMLCanvasElement) return nativeExposure(video)
  const stream = video.srcObject as MediaStream | null
  const track = stream?.getVideoTracks()[0]
  try {
    return cameraSettings(track?.getSettings?.() as TrackExposure | undefined)
  } catch {
    // A missing metadata API must not prevent relative or reference metering.
    return cameraSettings(undefined)
  }
}

// Start both canvas reads in the same task before waiting for the worker.
export async function sampleFrame(video: Preview, zoom: number, spot: Point | undefined,
  live: boolean, settings: ReturnType<typeof cameraSettings>, aspect: number) {
  const image = !live && spot ? freezePreview(video) : undefined
  const sample = image && spot ? spotLight(image, spot) : capture(video, zoom, spot, live, aspect)
  // A crop and a spot both need the full-frame reference. Keep the two
  // luminances on hold even if the phone lens is only confirmed later.
  const needAverage = settings.seconds && settings.iso && (!live || settings.aperture)
  const [light, average] = await Promise.all([sample, needAverage ? capture(video, 1, undefined, true) : sample])
  return { image, light, average, estimate: estimateEV100(settings, light, average) }
}
