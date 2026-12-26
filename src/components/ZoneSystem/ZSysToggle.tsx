import styles from './ZoneSystem.module.css'

interface ZSysToggleProps {
  enabled: boolean
  onChange: (enabled: boolean) => void
}

export function ZSysToggle({ enabled, onChange }: ZSysToggleProps) {
  return (
    <button
      type="button"
      className={styles.zsysToggle}
      onClick={() => onChange(!enabled)}
      aria-pressed={enabled}
      aria-label="Toggle Zone System"
    >
      Zone System
    </button>
  )
}
