// AnalogMeter — Combination Pairs 리스트.
// 하이라이트: matchF → 조리개 span, matchSS → 셔터 span 개별 강조.

import { useState } from 'react'
import type { ComboPairHighlighted, FRange, SSRange } from '../../types'
import { SettingsModal } from './SettingsModal'
import type { Theme } from '../../state/appState'
import styles from './ComboPairs.module.css'

interface ComboPairsListProps {
  aperture: number | null
  setAperture: (value: number | null) => void
  pairs: ComboPairHighlighted[]
  /** 아직 Measure를 누르지 않은 상태. */
  unmeasured?: boolean
  priorityF: FRange | null
  prioritySS: SSRange | null
  onChangePriority: (f: FRange | null, ss: SSRange | null) => void
  presetCount: number
  onSaveClick: () => void
  onLoadClick: () => void
  theme: Theme
  onThemeChange: (t: Theme) => void
  ev: number | null
}

export function ComboPairsList({
  aperture,
  setAperture,
  pairs,
  unmeasured,
  ev,
  priorityF,
  prioritySS,
  onChangePriority,
  presetCount,
  onSaveClick,
  onLoadClick,
  theme,
  onThemeChange,
}: ComboPairsListProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const preferred = pairs.find((p) => p.aperture === aperture)
  const active =
    preferred ??
    (priorityF || prioritySS ? pairs[0] : pairs.find((p) => p.aperture === 8)) ??
    pairs[0]
  return (
    <section className={styles.comboSection} aria-label="Exposure combinations">
      <header className={styles.header}>
        <strong>Exposure</strong>
        <button onClick={onSaveClick}>Save</button>
        <button onClick={onLoadClick}>Load{presetCount ? ' (' + presetCount + ')' : ''}</button>
        <button onClick={() => setSettingsOpen(true)}>Settings</button>
      </header>
      {unmeasured ? (
        <div className={styles.emptyState}>Measure to see exposure pairs</div>
      ) : !active ? (
        <div className={styles.emptyState}>
          {(ev ?? 0) > 0
            ? 'Too bright · Lower ISO or add an ND filter'
            : 'Too dark · Raise ISO or add light'}
        </div>
      ) : (
        <>
          <output className={styles.feature}>
            <span>
              <small>Aperture</small>
              {active.apertureLabel}
            </span>
            <span>
              <small>Shutter · s</small>
              {active.shutterLabel}
            </span>
          </output>
          <div className={styles.caption}>
            {aperture !== null && !preferred
              ? 'Selected aperture out of range'
              : pairs.length + ' pairs · Select an aperture'}
            <span>EV {ev?.toFixed(1)}</span>
          </div>
          <ul className={styles.pairList}>
            {pairs.map((p) => (
              <li key={p.aperture}>
                <button aria-pressed={p === active} onClick={() => setAperture(p.aperture)}>
                  <span className={p.matchF ? styles.matchHighlight : ''}>{p.apertureLabel}</span>
                  <span className={p.matchSS ? styles.matchHighlight : ''}>{p.shutterLabel}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {settingsOpen && (
        <SettingsModal
          priorityF={priorityF}
          prioritySS={prioritySS}
          theme={theme}
          onApply={(f, ss) => {
            setAperture(null)
            onChangePriority(f, ss)
            setSettingsOpen(false)
          }}
          onThemeChange={onThemeChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </section>
  )
}
