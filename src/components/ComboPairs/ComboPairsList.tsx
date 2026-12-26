import { ExposureTimer } from '../ExposureTimer'
import { useAppState } from '../../state/context'
import { presetLabel, sameRange } from '../../state/presets'
import type { CameraReading } from '../../lib/camera'
// AnalogMeter Combination Pairs 리스트.
// 하이라이트: matchF → 조리개 span, matchSS → 셔터 span 개별 강조.

import { useLayoutEffect, useRef, useState } from 'react'
import type { ComboPairHighlighted } from '../../types'
import { activePair, formatRelativeLight, formatAperture, formatShutter } from '../../lib/exposure-engine'
import { SettingsModal } from './SettingsModal'
import styles from './ComboPairs.module.css'

interface ComboPairsListProps {
  selection: number | null
  setSelection: (value: number | null) => void
  pairs: ComboPairHighlighted[]
  camera: boolean
  reading: CameraReading | null
  phoneAperture?: number
  onPhoneApertureChange?: (value: number | undefined) => void
  onLogClick: () => void
  ev: number | null
}

export function ComboPairsList({
  selection,
  setSelection,
  pairs,
  ev,
  camera,
  reading,
  phoneAperture,
  onPhoneApertureChange,
  onLogClick,
}: ComboPairsListProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const state = useAppState()
  const { gear, priorityF, prioritySS, zoneSysEnabled } = state
  const relative = reading?.stops
  const preset = state.presets.find(p => p.id === state.activePresetId)
  const activePresetName = presetLabel(preset, state)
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
        {camera ? (
          <div className={styles.pattern} role="group" aria-label="Metering pattern">
            <button aria-pressed={!zoneSysEnabled} onClick={() => state.setZoneSysEnabled(false)}>Average</button>
            <button aria-pressed={zoneSysEnabled} onClick={() => state.setZoneSysEnabled(true)}>Zone spot</button>
          </div>
        ) : (
          <strong>{activePresetName ?? 'Exposure'}</strong>
        )}
        <button onClick={onLogClick}>Log</button>
        <button onClick={() => setSettingsOpen(true)}>Settings</button>
      </header>
      {ev === null && relative !== undefined ? (
        <div className={styles.feature} role="status" aria-live={reading?.live ? 'off' : 'polite'}>
          <span className={styles.relative}>
            <small>Relative light</small>
            {formatRelativeLight(relative)}
          </span>
        </div>
      ) : active ? (
        <output className={styles.feature} aria-live={reading?.live ? 'off' : 'polite'}>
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
          {relative === undefined ? 'Waiting for a usable frame.' :
            reading?.needsAperture ? 'Enter the phone lens f-number or use a reference reading.' :
            reading?.live ? 'Camera data incomplete. Hold a reading to set a reference.' :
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
          activePresetName={activePresetName}
          onLoad={id => {
            setSelection(null)
            state.loadPreset(id)
          }}
          phoneAperture={phoneAperture}
          onPhoneApertureChange={onPhoneApertureChange}
          theme={state.theme}
          onApply={(f, ss, next) => {
            if (!sameRange(f, priorityF) || !sameRange(ss, prioritySS)) {
              setSelection(null)
            } else if (gear.hold !== next.hold) {
              setSelection(active ? next.hold === 'shutter' ? active.shutterSpeed : active.aperture : null)
            }
            state.setPriority(f, ss, next)
            setSettingsOpen(false)
          }}
          onThemeChange={state.setTheme}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </section>
  )
}
