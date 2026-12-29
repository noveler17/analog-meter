import { ControlIcon } from '../ControlIcon'
import { useLocale } from '../../i18n/context'
import { ExposureTimer } from '../ExposureTimer'
import { useAppState } from '../../state/context'
import type { CameraReading } from '../../lib/camera'
// AnalogMeter Combination Pairs 리스트.
// 하이라이트: matchF → 조리개 span, matchSS → 셔터 span 개별 강조.

import type { Gear } from '../../lib/gear'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ComboPairHighlighted } from '../../types'
import { activePair, formatAperture, formatShutter } from '../../lib/exposure-engine'
import styles from './ComboPairs.module.css'

interface ComboPairsListProps {
  selection: number | null
  setSelection: (value: number | null, axis?: Gear['hold']) => void
  pairs: ComboPairHighlighted[]
  camera: boolean
  reading: CameraReading | null
  saved?: { gear: Gear; changeAxis: (hold: Gear['hold'], value: number) => void }
  ev: number | null
}

export function ComboPairsList({
  selection,
  setSelection,
  pairs,
  ev,
  camera,
  reading,
  saved,
}: ComboPairsListProps) {
  const { t } = useLocale()
  const state = useAppState()
  const section = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const area = section.current!.parentElement!
    // Observe the allocated result area, never the list whose expansion we control.
    // Reserve a 48px readout, up to 44px of metadata and one 44px pair.
    const measure = () => setCompact(area.clientHeight < 136)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])
  const [open, setOpen] = useState(false)
  const expanded = !compact || open
  const toggle = useRef<HTMLButtonElement>(null)
  const group = useId()
  const gear = saved?.gear ?? state.gear
  const { priorityF, prioritySS } = state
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
    if (!list || !expanded) return
    const reveal = () => {
      if (!list.clientHeight) return
      // Allocate whole rows, including when an even number fits around the selection.
      const rows = Math.max(1, Math.floor(list.clientHeight / 44))
      list.style.setProperty('--rows', String(rows))
      const first = list.children[Math.max(0, activeIndex - Math.floor(rows / 2))] as HTMLLIElement
      list.scrollTop = first.offsetTop
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeIndex, active?.aperture, expanded, compact])

  function hold(next: 'aperture' | 'shutter') {
    if (compact) setOpen(true)
    if (!active || gear.hold === next) return
    const nextValue = next === 'shutter' ? active.shutterSpeed : active.aperture
    if (saved) return saved.changeAxis(next, nextValue)
    setSelection(nextValue, next)
    state.setPriority(priorityF, prioritySS, { ...gear, hold: next })
  }

  let caption = ''
  if (!saved && (priorityF || prioritySS) && !hasMatch) caption = t.noPriority
  if (selection !== null && !preferred) caption = (byTime ? formatShutter : formatAperture)(selection) + ' ' + t.rangeError
  const limited = gear.wide !== 1.2 || gear.narrow !== 22 || gear.fastest !== 1/8000 || gear.slowest !== 30
  return (
    <section ref={section} className={styles.comboSection} data-compact={compact || undefined}
      onKeyDown={event => {
        if (compact && open && event.key === 'Escape') {
          setOpen(false)
          toggle.current?.focus()
        }
      }} aria-label={t.combinations}>
      {active ? (
        <output className={styles.feature} aria-live={reading?.live ? 'off' : 'polite'}>
          <div>
            <button className={styles.axis} aria-pressed={!byTime} aria-label={t.lockAperture + ' ' + active.apertureLabel}
              onClick={() => hold('aperture')}>
              <small>
                {!byTime && <ControlIcon name="lock" size={14} />}
                {t.aperture}
              </small>
              {active.apertureLabel}
            </button>
          </div>
          <div>
            <button className={styles.axis} aria-pressed={byTime} aria-label={t.lockShutter + ' ' + active.shutterLabel}
              onClick={() => hold('shutter')}>
              <small>
                {byTime && <ControlIcon name="lock" size={14} />}
                {t.shutter}
              </small>
              {active.shutterLabel}
            </button>
          </div>
          {compact && <button type="button" ref={toggle} className={styles.expand} data-pairs
            aria-label={t.pairs} aria-expanded={expanded} aria-controls={group}
            onClick={() => setOpen(!open)}><ControlIcon name="expand" size={22} /></button>}
        </output>
      ) : (
        <div className={styles.feature} data-empty>
          <span className={styles.relative}>
            <small>{t.exposure}</small>
            {ev === null ? t.noReading : t.noPair}
          </span>
        </div>
      )}
      {timer !== null && <ExposureTimer seconds={timer} onClose={() => setTimer(null)} />}
      {ev !== null && !active && (
        <div className={styles.emptyState}>
          {limited ? t.limits : ev > 0
            ? t.tooBright
            : t.tooDark}
        </div>
      )}
      {ev !== null && active && (
        <>
          <div className={styles.caption} hidden={!expanded && !caption && !gear.nd && active.shutterSpeed < 1}>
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
            <span hidden={!expanded}>{camera && t.shootingEV + ' '}<span>EV {ev.toFixed(1)}</span></span>
          </div>
          <ul id={group} hidden={!expanded} ref={listRef} className={styles.pairList} role="radiogroup" aria-label={t.pairs}>
            {pairs.map((p) => (
              <li key={axis(p)} role="none">
                <label className={p.matchF && p.matchSS ? styles.both : undefined}>
                  <input
                    type="radio"
                    name={group}
                    checked={p === active}
                    onChange={() => setSelection(axis(p))}
                    // A suggested fallback is already checked. Tapping it adopts it explicitly.
                    onClick={event => {
                      if (p === active && !preferred) setSelection(axis(p))
                      if (compact && event.detail > 0) {
                        setOpen(false)
                        toggle.current?.focus({ preventScroll: true })
                      }
                    }}
                  />
                  <span className={p.matchF ? styles.matchHighlight : ''}>{p.apertureLabel}</span>
                  <span className={p.matchSS ? styles.matchHighlight : ''}>{p.shutterLabel}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
