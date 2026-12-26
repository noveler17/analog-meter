import { ExposureTimer } from '../ExposureTimer'
import { useAppState } from '../../state/context'
import type { Gear } from '../../lib/gear'
// AnalogMeter Combination Pairs 리스트.
// 하이라이트: matchF → 조리개 span, matchSS → 셔터 span 개별 강조.

import { useLayoutEffect, useRef, useState } from 'react'
import type { ComboPairHighlighted, FRange, SSRange } from '../../types'
import { activePair, formatRelativeLight, formatAperture, formatShutter } from '../../lib/exposure-engine'
import { SettingsModal } from './SettingsModal'
import type { Theme } from '../../state/appState'
import styles from './ComboPairs.module.css'

function sameRange(a: FRange | SSRange | null, b: FRange | SSRange | null) {
  return a?.[0] === b?.[0] && a?.[1] === b?.[1]
}

interface ComboPairsListProps {
  selection: number | null
  setSelection: (value: number | null) => void
  pairs: ComboPairHighlighted[]
  priorityF: FRange | null
  prioritySS: SSRange | null
  onChangePriority: (f: FRange | null, ss: SSRange | null, gear: Gear) => void
  relative?: number
  onLogClick: () => void
  presetCount: number
  onSaveClick: () => void
  onLoadClick: () => void
  theme: Theme
  onThemeChange: (t: Theme) => void
  ev: number | null
}

export function ComboPairsList({
  selection,
  setSelection,
  pairs,
  ev,
  priorityF,
  prioritySS,
  onChangePriority,
  relative,
  onLogClick,
  presetCount,
  onSaveClick,
  onLoadClick,
  theme,
  onThemeChange,
}: ComboPairsListProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { gear } = useAppState()
  const [timer, setTimer] = useState<number | null>(null)
  const byTime = gear.hold === 'shutter'
  const axis = (p: ComboPairHighlighted) => byTime ? p.shutterSpeed : p.aperture
  const preferred = pairs.find(p => axis(p) === selection)
  const best = pairs[0]
  const hasMatch = best?.matchF || best?.matchSS
  const active = activePair(pairs, selection, gear.hold)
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

  let caption = pairs.length === 1 ? '1 pair' : pairs.length + ' pairs'
  if ((priorityF || prioritySS) && !hasMatch) caption = 'No priority match'
  if (selection !== null && !preferred) caption = (byTime ? formatShutter : formatAperture)(selection) + ' out of range'
  if (gear.nd) caption += ', ND ' + gear.nd
  const limited = gear.wide !== 1.2 || gear.narrow !== 22 || gear.fastest !== 1/8000 || gear.slowest !== 30
  return (
    <section className={styles.comboSection} aria-label="Exposure combinations">
      <header className={styles.header} aria-label="Meter tools">
        <strong>Exposure</strong>
        <button onClick={onSaveClick}>Save</button>
        <button disabled={!presetCount} onClick={onLoadClick}>
          Load
        </button>
        <button onClick={onLogClick}>Log</button>
        <button onClick={() => setSettingsOpen(true)}>Settings</button>
      </header>
      {ev === null && relative !== undefined ? (
        <div className={styles.feature} role="status">
          <span className={styles.relative}>
            <small>Relative light</small>
            {formatRelativeLight(relative)}
          </span>
        </div>
      ) : active ? (
        <output className={styles.feature}>
          <span>
            <small>{preferred && !byTime ? 'Held aperture' : 'Aperture'}</small>
            {active.apertureLabel}
          </span>
          {active.shutterSpeed >= 1 ? (
            <button className={styles.timer} onClick={() => setTimer(active.shutterSpeed)}>
              <small>{preferred && byTime ? 'Held (Timer)' : 'Shutter Timer'} ↗</small>
              {active.shutterLabel}
            </button>
          ) : (
            <span>
              <small>{byTime ? preferred ? 'Held shutter' : 'Hold shutter' : 'Shutter (s)'}</small>
              {active.shutterLabel}
            </span>
          )}
        </output>
      ) : (
        <div className={styles.feature} data-empty>
          <span className={styles.relative}>
            <small>Exposure</small>
            {ev === null ? 'No reading' : 'No matching pair'}
          </span>
        </div>
      )}
      {timer !== null && <ExposureTimer seconds={timer} onClose={() => setTimer(null)} />}
      {ev === null && (
        <div className={styles.emptyState}>
          {relative === undefined ? 'Take a reading to hold the current light.' :
            'Use Set reference with EV or metered camera settings to see exposure pairs.'}
        </div>
      )}
      {ev !== null && !active && (
        <div className={styles.emptyState}>
          {limited ? 'Check camera limits, filter and ISO.' : ev > 0
            ? 'Too bright. Lower ISO or add an ND filter.'
            : 'Too dark. Raise ISO or add light.'}
        </div>
      )}
      {ev !== null && active && (
        <>
          <div className={styles.caption}>
            {caption}
            <span>EV {ev.toFixed(1)}</span>
          </div>
          <ul ref={listRef} className={styles.pairList} role="radiogroup" aria-label="Exposure pairs">
            {pairs.map((p) => (
              <li key={axis(p)} role="none">
                <label className={p.matchF && p.matchSS ? styles.both : undefined}>
                  <input
                    type="radio"
                    name="exposure-pair"
                    checked={p === active}
                    onChange={() => setSelection(axis(p))}
                    // A suggested fallback is already checked. Tapping it adopts it explicitly.
                    onClick={p === active && !preferred ? () => setSelection(axis(p)) : undefined}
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
          onApply={(f, ss, next) => {
            if (!sameRange(f, priorityF) || !sameRange(ss, prioritySS)) {
              setSelection(null)
            } else if (gear.hold !== next.hold) {
              setSelection(active ? next.hold === 'shutter' ? active.shutterSpeed : active.aperture : null)
            }
            onChangePriority(f, ss, next)
            setSettingsOpen(false)
          }}
          onThemeChange={onThemeChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </section>
  )
}
