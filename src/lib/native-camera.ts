import { Capacitor, registerPlugin } from '@capacitor/core'
import { cameraSettings } from './camera-exposure'

type Session = { session: string }
interface Frame {
  jpeg?: string
  rotation?: number
  iso?: number
  seconds?: number
  fNumber?: number
}
interface MeterCamera {
  start(options: Session): Promise<void>
  read(options: Session): Promise<Frame>
  stop(options: Session): Promise<void>
}

let sessionCounter = 0
const camera = registerPlugin<MeterCamera>('MeterCamera')
export const nativeCamera = Capacitor.isNativePlatform()
const frames = new WeakMap<HTMLCanvasElement, { time: number; settings: ReturnType<typeof cameraSettings> }>()

export function nativeExposure(canvas: HTMLCanvasElement) {
  const frame = frames.get(canvas)
  if (!frame || performance.now() - frame.time > 1500) throw new Error('Camera stalled')
  return frame.settings
}

// Pull at most one preview at a time. Neither the bridge nor the web view
// needs a backlog of images while the user is reviewing a reading.
export async function startNativeCamera(canvas: HTMLCanvasElement, signal: AbortSignal,
  ended: () => void, resize: () => void) {
  const options = { session: Date.now() + '-' + ++sessionCounter }
  let timer: number | undefined
  let watchdog: number | undefined
  signal.addEventListener('abort', () => {
    clearTimeout(timer)
    clearTimeout(watchdog)
    frames.delete(canvas)
    canvas.width = 0
    void camera.stop(options).catch(() => {})
  }, { once: true })
  try {
    await camera.start(options)
  } catch (error) {
    if ((error as { code?: string }).code === 'DENIED') throw new DOMException('Camera denied', 'NotAllowedError')
    throw error
  }
  if (signal.aborted) return
  watchdog = window.setTimeout(ended, 8000)
  await new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort', () => resolve(), { once: true })
    async function read() {
      const frame = await camera.read(options)
      if (signal.aborted) return
      if (frame.jpeg) {
        const image = new Image()
        image.src = 'data:image/jpeg;base64,' + frame.jpeg
        await image.decode()
        if (signal.aborted) return
        const degrees = frame.rotation ?? 0
        const swap = degrees % 180 !== 0
        const width = swap ? image.height : image.width
        const height = swap ? image.width : image.height
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
          resize()
        }
        const ctx = canvas.getContext('2d')!
        ctx.setTransform(1, 0, 0, 1, width / 2, height / 2)
        ctx.rotate(degrees * Math.PI / 180)
        ctx.drawImage(image, -image.width / 2, -image.height / 2)
        // Publish metadata in the same JS task as the corresponding pixels.
        const settings = cameraSettings({ iso: frame.iso, fNumber: frame.fNumber,
          exposureTime: frame.seconds == null ? undefined : frame.seconds * 10000 })
        frames.set(canvas, { settings, time: performance.now() })
        clearTimeout(watchdog)
        watchdog = window.setTimeout(ended, 1500)
        resolve()
      }
      timer = window.setTimeout(poll, 70)
    }
    function poll() {
      void read().catch(error => {
        if (frames.has(canvas)) ended()
        else reject(error)
      })
    }
    poll()
  })
}
