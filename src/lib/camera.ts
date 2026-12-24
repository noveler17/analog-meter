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

// Read only the requested crop. Bound memory even for a full-resolution 4K stream.
// A short-lived worker keeps a pending reading independent of later requests.
export async function capture(video: HTMLVideoElement, zoom: number, spot?: Point) {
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
  const ratio = Math.min(1, 640 / Math.max(rect.width, rect.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(rect.width * ratio))
  canvas.height = Math.max(1, Math.round(rect.height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Cannot read camera image.')
  ctx.drawImage(video, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height)
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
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
