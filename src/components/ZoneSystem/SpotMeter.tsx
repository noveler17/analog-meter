import type { Point } from '../../lib/geometry'
import { ZONE_GRADIENT_STEPS } from '../../tokens'
import type { ZoneIndex } from '../../types'
import styles from './ZoneSystem.module.css'

// Leave the image tappable even a few pixels from the last sample.
export function SpotMeter({ x, y, zone }: Point & { zone: ZoneIndex }) {
  return (
    <span
      aria-hidden="true"
      className={styles.spotMarker}
      style={{ left: x * 100 + '%', top: y * 100 + '%', borderColor: ZONE_GRADIENT_STEPS[zone] }}
    />
  )
}
