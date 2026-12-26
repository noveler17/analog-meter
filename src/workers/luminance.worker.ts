import { averageLuminance } from '../lib/exposure-engine'

self.onmessage = ({ data }: MessageEvent<Uint8ClampedArray>) => {
  self.postMessage(averageLuminance(data))
}
