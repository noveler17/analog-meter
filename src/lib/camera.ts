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
  // A hidden finder has no layout box, but its source can still supply frames.
  const [width, height] = dimensions(video)
  if (!width || !height ||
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

// The preview can be suspended independently of the held reading and its editor.
export function watchCamera(player: Preview, resize: () => void, events: {
  suspend: () => void
  ready: () => void
  interrupted: (reason: 'paused' | 'disconnected') => void
  failed: (error: unknown) => void
}) {
  let session: AbortController | undefined
  let hidden = document.hidden
  let disposed = false
  let generation = 0
  let timeout: number | undefined
  const track = () => player instanceof HTMLVideoElement
    ? (player.srcObject as MediaStream | null)?.getVideoTracks()[0] : undefined

  function stopWaiting() {
    clearTimeout(timeout)
    timeout = undefined
  }

  function close() {
    stopWaiting()
    session?.abort()
    session = undefined
  }

  async function connect() {
    if (disposed || hidden) return
    close()
    session = new AbortController()
    const { signal } = session
    let connected = false
    const interrupt = (reason: 'paused' | 'disconnected') => {
      if (signal.aborted || hidden || document.hidden) return
      if (reason === 'paused' && player instanceof HTMLVideoElement && !player.paused) return
      // Some browsers report track loss only after the page becomes visible.
      if (timeout !== undefined) return void connect()
      close()
      if (connected) events.interrupted(reason)
      else events.failed(new Error('Camera interrupted during startup'))
    }
    try {
      await startCamera(player, signal, () => interrupt('disconnected'), resize)
      if (signal.aborted) return
      connected = true
      player.addEventListener('pause', () => interrupt('paused'), { signal })
      if (!hidden && timeout === undefined) events.ready()
    } catch (error) {
      if (signal.aborted) return
      close()
      if (!hidden) events.failed(error)
    }
  }

  function visibility() {
    if (document.hidden === hidden) return
    hidden = document.hidden
    const token = ++generation
    const live = track()
    if (hidden) {
      events.suspend()
      stopWaiting()
      // Retain the browser grant. Native plugins release the device on background.
      if (live?.readyState === 'live') live.enabled = false
      else close()
      return
    }
    if (!(player instanceof HTMLVideoElement) || live?.readyState !== 'live') {
      void connect()
      return
    }
    live.enabled = true
    const current = () => !disposed && token === generation && live === track()
    // A surviving track may still be muted or frozen by the OS. Do not
    // measure its last frame while waiting for the first frame after resume.
    const reopen = () => { if (current()) void connect() }
    const resumed = () => {
      if (!current() || live.muted) return
      stopWaiting()
      events.ready()
    }
    timeout = window.setTimeout(reopen, 1800)
    void player.play().then(() => {
      if (!current()) return
      if (player.requestVideoFrameCallback) player.requestVideoFrameCallback(resumed)
      else resumed()
    }, reopen)
  }

  document.addEventListener('visibilitychange', visibility)
  // Avoid opening the camera during React StrictMode's discarded mount.
  queueMicrotask(() => void connect())
  return {
    retry: connect,
    dispose() {
      disposed = true
      document.removeEventListener('visibilitychange', visibility)
      close()
    },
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
  if (video instanceof HTMLCanvasElement) return { sensor: nativeExposure(video), key: undefined }
  const stream = video.srcObject as MediaStream | null
  const track = stream?.getVideoTracks()[0]
  try {
    const info = track?.getSettings?.() as (MediaTrackSettings & TrackExposure & { zoom?: number }) | undefined
    // A logical camera may switch physical lenses as its hardware zoom changes.
    const key = info?.deviceId ? 'analog-meter:lens:' + JSON.stringify([info.deviceId, info.zoom ?? null]) : undefined
    return { sensor: cameraSettings(info), key }
  } catch {
    // A missing metadata API must not prevent relative or reference metering.
    return { sensor: cameraSettings(undefined), key: undefined }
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
