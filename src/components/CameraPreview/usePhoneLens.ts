import { useCallback, useRef, useState } from 'react'
import { exposureSettings, type Preview } from '../../lib/camera'
import { withLens } from '../../lib/camera-exposure'
import { readJSON, writeSetting } from '../../state/storage'

type Lens = { key?: string; aperture?: number; automatic?: boolean; reported?: boolean }
function valid(value: unknown): value is number {
  return typeof value === 'number' && value >= 0.7 && value <= 32
}

function restore(key?: string): Lens {
  const saved = key ? readJSON(key) as Lens | null : null
  return saved && valid(saved.aperture)
    ? { key, aperture: saved.aperture, automatic: saved.automatic === true } : { key }
}

export function usePhoneLens() {
  const [lens, setLens] = useState<Lens>({})
  const last = useRef<Lens>({})
  const publish = useCallback((next: Lens) => {
    const prev = last.current
    if (prev.key === next.key && prev.aperture === next.aperture &&
        prev.automatic === next.automatic && prev.reported === next.reported) return
    last.current = next
    setLens(next)
  }, [])
  const remember = useCallback((aperture?: number, automatic = false, reported = false) => {
    const prev = last.current
    const key = prev.key
    if (key && (prev.aperture !== aperture || prev.automatic !== automatic)) {
      writeSetting(key, JSON.stringify(aperture ? { aperture, automatic } : null))
    }
    publish({ key, aperture, automatic, reported })
  }, [publish])
  const observe = useCallback((preview: Preview) => {
    const { sensor, key } = exposureSettings(preview)
    if (last.current.key !== key) publish(restore(key))
    if (valid(sensor.aperture)) remember(sensor.aperture, true, true)
    else if (last.current.reported) publish(key ? { ...last.current, reported: false } : {})
    return { sensor, settings: withLens(sensor, last.current.aperture) }
  }, [publish, remember])
  const reset = useCallback(() => publish({}), [publish])
  return { lens, observe, remember, reset }
}
