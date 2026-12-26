// AnalogMeter — Combination Pairs 리스트.
// 하이라이트: matchF → 조리개 span, matchSS → 셔터 span 개별 강조.

import { useLayoutEffect, useRef, useState } from 'react'
import type { ComboPairHighlighted, FRange, SSRange } from '../../types'
import { formatAperture } from '../../lib/exposure-engine'
import { SettingsModal } from './SettingsModal'
import type { Theme } from '../../state/appState'
import styles from './ComboPairs.module.css'

function sameRange(a: FRange | SSRange | null, b: FRange | SSRange | null) {
  return a?.[0] === b?.[0] && a?.[1] === b?.[1]
}

interface ComboPairsListProps {
  aperture: number | null
  setAperture: (value: number | null) => void
  pairs: ComboPairHighlighted[]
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
  const best = pairs[0]
  const hasMatch = best?.matchF || best?.matchSS
  const active = preferred ?? (hasMatch ? best : pairs.find((p) => p.aperture === 8) ?? best)
  const listRef = useRef<HTMLUListElement>(null)
  const activeIndex = active ? pairs.indexOf(active) : -1

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const item = list.children[activeIndex] as HTMLLIElement
    const reveal = () => {
      list.scrollLeft = item.offsetLeft - (list.clientWidth - item.offsetWidth) / 2
      list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeIndex, active?.aperture])

  let caption = pairs.length === 1 ? 'Only available pair' : pairs.length + ' pairs · Select an aperture'
  if ((priorityF || prioritySS) && !hasMatch) caption = 'No priority match'
  if (aperture !== null && !preferred) caption = formatAperture(aperture) + ' out of range'
  return (
    <section className={styles.comboSection} aria-label="Exposure combinations">
      <header className={styles.header}>
        <strong>Exposure</strong>
        <button onClick={onSaveClick}>Save</button>
        <button disabled={!presetCount} onClick={onLoadClick}>
          Load{presetCount ? ' (' + presetCount + ')' : ''}
        </button>
        <button onClick={() => setSettingsOpen(true)}>Settings</button>
      </header>
      {ev === null ? (
        <div className={styles.emptyState}>Exposure pairs appear after a reading</div>
      ) : !active ? (
        <div className={styles.emptyState}>
          {ev > 0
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
            {caption}
            <span>EV {ev.toFixed(1)}</span>
          </div>
          <ul ref={listRef} className={styles.pairList} role="radiogroup" aria-label="Exposure pairs">
            {pairs.map((p) => (
              <li key={p.aperture} role="none">
                <label className={p.matchF && p.matchSS ? styles.both : undefined}>
                  <input
                    type="radio"
                    name="exposure-pair"
                    checked={p === active}
                    onChange={() => setAperture(p.aperture)}
                    // A suggested fallback is already checked. Tapping it adopts it explicitly.
                    onClick={p === active && !preferred ? () => setAperture(p.aperture) : undefined}
                  />
                  <span className={p.matchF ? styles.matchHighlight : ''}>{p.apertureLabel}</span>
                  <span className={p.matchSS ? styles.matchHighlight : ''}>{p.shutterLabel}</span>
                </label>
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
            if (!sameRange(f, priorityF) || !sameRange(ss, prioritySS)) {
              setAperture(null)
              onChangePriority(f, ss)
            }
            setSettingsOpen(false)
          }}
          onThemeChange={onThemeChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </section>
  )
}
