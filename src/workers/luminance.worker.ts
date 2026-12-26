/// <reference lib="WebWorker" />

import { averageLuminance, classifyZone, classifyZoneByEV, luminanceToEV100, spotLuminance } from '../lib/exposure-engine'
import type { WorkerRequest, WorkerResult } from '../types'

const worker = self as unknown as DedicatedWorkerGlobalScope
let context: OffscreenCanvasRenderingContext2D | null = null

worker.onmessage = ({ data: { id, frame, spot } }: MessageEvent<WorkerRequest>) => {
  const { width, height } = frame
  try {
    if (!context || context.canvas.width !== width || context.canvas.height !== height) {
      context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
    }
    if (!context) throw new Error('Camera frame analysis unavailable')
    context.drawImage(frame, 0, 0)
    const { data } = context.getImageData(0, 0, width, height)
    const mean = averageLuminance(data)
    const evRaw = luminanceToEV100(spot ? spotLuminance(data, width, height, spot.x, spot.y) : mean)
    const zone = spot ? classifyZoneByEV(evRaw, luminanceToEV100(mean)) : classifyZone(mean)
    worker.postMessage({ type: 'reading', id, evRaw, zone } satisfies WorkerResult)
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Camera frame analysis failed'
    worker.postMessage({ type: 'error', id, error } satisfies WorkerResult)
  } finally {
    frame.close()
  }
}
