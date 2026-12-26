import type { Point, WorkerRequest, WorkerResult, ZoneIndex } from '../types'

interface StartCameraOptions {
  video: HTMLVideoElement
  signal: AbortSignal
  onError: (message: string) => void
  onReading: (evRaw: number, zone: ZoneIndex, measuredAt: number) => void
}

export interface CameraSession {
  detectedZoom?: number
  measure: (spot?: Point) => Promise<void>
  cancelPending: () => void
}

export async function startCamera({ video, signal, onError, onReading }: StartCameraOptions): Promise<CameraSession> {
  const worker = new Worker(
    new URL('../workers/luminance.worker.ts', import.meta.url),
    { type: 'module' },
  )

  // 가장 최근 요청만 표시한다. 모드 전환 시 진행 중인 캡처와 응답도 무효화한다.
  let latest = 0
  let measuredAt = 0
  worker.onmessage = ({ data }: MessageEvent<WorkerResult>) => {
    if (signal.aborted || data.id !== latest) return
    if (data.type === 'error') onError(data.error)
    else onReading(data.evRaw, data.zone, measuredAt)
  }
  worker.onerror = (e) => {
    if (!signal.aborted) onError(e.message || 'Camera frame analysis failed')
  }

  let stream: MediaStream | undefined
  const stop = () => {
    worker.terminate()
    stream?.getTracks().forEach((track) => track.stop())
    if (video.srcObject === stream) video.srcObject = null
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    signal.throwIfAborted()
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    })
    signal.throwIfAborted()
    video.srcObject = stream
    video.muted = true
    video.playsInline = true
    await video.play()
    signal.throwIfAborted()
  } catch (err) {
    stop()
    throw err
  }

  const track = stream.getVideoTracks()[0]
  const { zoom: detectedZoom } = track.getSettings() as MediaTrackSettings & { zoom?: number }
  track.addEventListener('ended', () => {
    if (!signal.aborted) onError('Camera disconnected')
  })

  const measure = async (spot?: Point) => {
    const id = ++latest
    measuredAt = Date.now()
    try {
      if (video.readyState < 2) throw new Error('No camera frame available')
      const frame = await createImageBitmap(video)
      if (signal.aborted || id !== latest) return frame.close()
      worker.postMessage({ id, frame, spot } satisfies WorkerRequest, [frame])
    } catch (err) {
      if (!signal.aborted && id === latest) onError(err instanceof Error ? err.message : 'Camera capture failed')
    }
  }
  return { detectedZoom, measure, cancelPending: () => { latest++ } }
}
