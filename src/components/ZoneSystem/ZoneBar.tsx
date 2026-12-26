import { ZONES } from '../../tokens'
import { ZONE_ROMAN, type ZoneIndex } from '../../types'
import styles from './ZoneSystem.module.css'

interface ZoneBarProps {
  selectedZone: ZoneIndex
  onSelectZone: (zone: ZoneIndex) => void
}

export function ZoneBar({ selectedZone, onSelectZone }: ZoneBarProps) {
  return (
    <div className={styles.zoneBar} role="group" aria-label="Target zone">
      {ZONES.COLORS.slice(ZONES.BAR_MIN, ZONES.BAR_MAX + 1).map((color, index) => {
        const zone = (ZONES.BAR_MIN + index) as ZoneIndex
        return (
          <button
            key={zone}
            type="button"
            style={{ background: color }}
            aria-label={`Select Zone ${ZONE_ROMAN[zone]}`}
            aria-pressed={selectedZone === zone}
            onClick={() => onSelectZone(zone)}
          >
            {ZONE_ROMAN[zone]}
          </button>
        )
      })}
    </div>
  )
}
