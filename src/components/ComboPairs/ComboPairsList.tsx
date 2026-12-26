import { ControlIcon } from '../ControlIcon'
import { useLocale } from '../../i18n/context'
import { ExposureTimer } from '../ExposureTimer'
import { useAppState } from '../../state/context'
import { presetLabel, sameRange } from '../../state/presets'
import type { CameraReading } from '../../lib/camera'
// AnalogMeter Combination Pairs 리스트.
// 하이라이트: matchF → 조리개 span, matchSS → 셔터 span 개별 강조.

import { useLayoutEffect, useRef, useState } from 'react'
import type { ComboPairHighlighted } from '../../types'
import { activePair, formatAperture, formatShutter } from '../../lib/exposure-engine'
import { SettingsModal } from './SettingsModal'
import styles from './ComboPairs.module.css'

interface ComboPairsListProps {
  selection: number | null
  setSelection: (value: number | null) => void
  pairs: ComboPairHighlighted[]
  starting: boolean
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
  starting,
  camera,
  reading,
  phoneAperture,
  onPhoneApertureChange,
  onLogClick,
}: ComboPairsListProps) {
  const { t } = useLocale()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const state = useAppState()
  const { gear, priorityF, prioritySS, zoneSysEnabled } = state
  const referenceStep = reading?.needsAperture ? t.settings + ' → ' + t.phone :
    reading?.live ? (zoneSysEnabled ? t.center : t.measure) + ' → ' + t.reference : t.reference
  const preset = state.presets.find(p => p.id === state.activePresetId)
  const activePresetName = presetLabel(preset, state, t.edited)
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

  function hold(next: 'aperture' | 'shutter') {
    if (!active || gear.hold === next) return
    setSelection(next === 'shutter' ? active.shutterSpeed : active.aperture)
    state.setPriority(priorityF, prioritySS, { ...gear, hold: next })
  }

  let caption = gear.nd ? '' : t.pairCount(pairs.length)
  if ((priorityF || prioritySS) && !hasMatch) caption = t.noPriority
  if (selection !== null && !preferred) caption = (byTime ? formatShutter : formatAperture)(selection) + ' ' + t.rangeError
  const limited = gear.wide !== 1.2 || gear.narrow !== 22 || gear.fastest !== 1/8000 || gear.slowest !== 30
  return (
    <section className={starting ? styles.launchTools : styles.comboSection} aria-label={t.combinations}>
      <header className={styles.header} aria-label={t.tools}>
        {camera ? (
          <div className={styles.pattern} role="group" aria-label={t.pattern}>
            <button aria-pressed={!zoneSysEnabled} onClick={() => state.setZoneSysEnabled(false)}>{t.average}</button>
            <button aria-pressed={zoneSysEnabled} onClick={() => state.setZoneSysEnabled(true)}>{t.zoneSpot}</button>
          </div>
        ) : (
          <strong>{activePresetName ?? (starting ? '' : t.manualCalc)}</strong>
        )}
        <button onClick={onLogClick}><ControlIcon name="log" />{t.log}</button>
        <button onClick={() => setSettingsOpen(true)}><ControlIcon name="settings" />{t.settings}</button>
      </header>
      {!starting && (ev === null && reading ? (
        <div className={styles.feature} data-empty role="status" aria-live={reading?.live ? 'off' : 'polite'}>
          <span className={styles.relative}>
            <small>{t.relative}</small>
            {referenceStep}
          </span>
        </div>
      ) : active ? (
        <output className={styles.feature} aria-live={reading?.live ? 'off' : 'polite'}>
          <div>
            <button className={styles.axis} aria-pressed={!byTime} aria-label={t.lockAperture + ' ' + active.apertureLabel}
              onClick={() => hold('aperture')}>
              <small>
                {!byTime && <ControlIcon name="lock" size={14} />}
                <span>{byTime ? t.aperture : t.lockAperture}</span>
                <span>{t.aperture}</span>
              </small>
              {active.apertureLabel}
            </button>
          </div>
          <div>
            <button className={styles.axis} aria-pressed={byTime} aria-label={t.lockShutter + ' ' + active.shutterLabel}
              onClick={() => hold('shutter')}>
              <small>
                {byTime && <ControlIcon name="lock" size={14} />}
                <span>{byTime ? t.lockShutter : t.shutterSeconds}</span>
                <span>{t.shutter}</span>
              </small>
              {active.shutterLabel}
            </button>
          </div>
        </output>
      ) : (
        <div className={styles.feature} data-empty>
          <span className={styles.relative}>
            <small>{t.exposure}</small>
            {ev === null ? t.noReading : t.noPair}
          </span>
        </div>
      ))}
      {timer !== null && <ExposureTimer seconds={timer} onClose={() => setTimer(null)} />}
      {!starting && ev === null && (
        <div className={styles.emptyState}>
          {!reading ? t.manualAlternative :
            reading.needsAperture ? t.needAperture :
            reading.live ? t.incomplete :
            t.needReference}
        </div>
      )}
      {ev !== null && !active && (
        <div className={styles.emptyState}>
          {limited ? t.limits : ev > 0
            ? t.tooBright
            : t.tooDark}
        </div>
      )}
      {ev !== null && active && (
        <>
          <div className={styles.caption}>
            <span>
              {caption}
              {gear.nd > 0 && <span className={styles.filter}>{caption && ', '}ND {gear.nd} EV</span>}
            </span>
            {active.shutterSpeed >= 1 && (
              <button className={styles.timer} aria-label={t.shutterTimer} onClick={() => setTimer(active.shutterSpeed)}>
                <ControlIcon name="timer" size={17} />
                <span>{t.shutterTimer}</span>
              </button>
            )}
            <span>EV {ev.toFixed(1)}</span>
          </div>
          <ul ref={listRef} className={styles.pairList} role="radiogroup" aria-label={t.pairs}>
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
          needsAperture={reading?.needsAperture}
          phoneAperture={phoneAperture}
          onPhoneApertureChange={onPhoneApertureChange}
          theme={state.theme}
          onApply={(f, ss, next) => {
            if (!sameRange(f, priorityF) || !sameRange(ss, prioritySS)) {
              setSelection(null)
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
