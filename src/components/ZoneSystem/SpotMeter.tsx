import { SPOT_FRACTION, type Point } from '../../lib/geometry'
import { ZONE_GRADIENT_STEPS } from '../../tokens'
import type { ZoneIndex } from '../../types'
import styles from './ZoneSystem.module.css'

// Leave the image tappable even a few pixels from the last sample.
export function SpotMeter({ x, y, zone }: Point & { zone?: ZoneIndex }) {
  return (
    <span
      aria-hidden="true"
      className={styles.spotMarker}
      data-spot={zone === undefined ? 'live' : 'held'}
      style={{
        left: x * 100 + '%', top: y * 100 + '%',
        width: `clamp(26px, ${SPOT_FRACTION * 100}cqmin, 32px)`,
        borderColor: zone === undefined ? 'white' : ZONE_GRADIENT_STEPS[zone],
      }}
    />
  )
}
