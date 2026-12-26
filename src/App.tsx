import { ControlIcon } from './components/ControlIcon'
import { logEntry } from './i18n/log'
import { useLocale } from './i18n/context'
import { useCallback, useEffect, useState } from 'react'
import { CameraPreview } from './components/CameraPreview/CameraPreview'
import { ManualMeter } from './components/ManualMeter'
import { ComboPairsList } from './components/ComboPairs/ComboPairsList'
import { FilmStart, FilmButton } from './components/FilmSpeed'
import { ECDial } from './components/Dials/ECDial'
import type { CameraReading, ReadingSource } from './lib/camera'
import { AppStateProvider } from './state/appState'
import { useAppState } from './state/context'
import { useMeterLog } from './state/useMeterLog'
import { MeterLog } from './components/MeterLog'
import { ZONE_ROMAN } from './types'
import { activePair, applyHighlight, exposureEV, generateCombos, sortByPriority } from './lib/exposure-engine'
import styles from './App.module.css'

function AppShell() {
  const { t } = useLocale()
  const state = useAppState()
  const [mode, setMode] = useState<'film' | 'camera' | 'manual'>('film')
  const camera = mode === 'camera'
  const starting = mode === 'film'
  const [selection, setSelection] = useState<number | null>(null)
  const [manual, setManual] = useState(12)
  const [reading, setReading] = useState<CameraReading | null>(null)
  const [phoneAperture, setPhoneAperture] = useState<number>()
  // Missing metadata in a single frame does not end the active lens session.
  const [phoneSupported, setPhoneSupported] = useState(false)
  const receiveReading = useCallback((next: CameraReading | null) => {
    if (next?.needsAperture) setPhoneSupported(true)
    setReading(previous => {
      if (previous?.live && next?.live && previous.ev === next.ev &&
          previous.stops === next.stops && previous.source === next.source &&
          previous.needsAperture === next.needsAperture) return previous
      return next
    })
  }, [])
  const endSession = useCallback(() => {
    setPhoneSupported(false)
    setPhoneAperture(undefined)
    setReading(null)
  }, [])
  const zone = camera && state.zoneSysEnabled ? state.selectedZone : undefined
  const raw = mode === 'manual' ? manual : reading?.ev ?? null
  const ev = raw === null ? null : exposureEV(raw, state.ei, state.ec, zone) - state.gear.nd
  const log = useMeterLog()
  const [showLog, setShowLog] = useState(false)
  function combinations(value: number) {
    return sortByPriority(applyHighlight(generateCombos(value, state.gear), state.priorityF, state.prioritySS))
  }
  const pairs = ev === null ? [] : combinations(ev)

  // Reference edits belong to the exposure as captured, even after a dial change.
  function record(id: number, stops: number, absolute: number | null, source: ReadingSource) {
    function write(value: number | null, replaceOnly: boolean, origin: ReadingSource) {
      const pair = value === null ? null : activePair(
        combinations(exposureEV(value, state.ei, state.ec, zone) - state.gear.nd), selection, state.gear.hold)
      log.update(logEntry({
        id, stops, ev: value, source: origin, pair,
        iso: state.iso, ei: state.expiry ? state.ei : undefined, nd: state.gear.nd,
        area: zone === undefined ? { mm: state.focalLength35mm, ec: state.ec } : { zone },
      }), replaceOnly)
    }
    write(absolute, false, source)
    return (value: number | null, next: ReadingSource) => write(value, true, next)
  }

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme =
        state.theme === 'system' ? (mq.matches ? 'dark' : 'light') : state.theme
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [state.theme])

  return (
    <div className={starting ? styles.launch : styles.app}>
      <section className={styles.leftPanel}>
        {starting && <header className={styles.brand}>
          <svg width="26" height="26" viewBox="-13 -13 26 26" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <path
                key={i}
                transform={'rotate(' + i * 60 + ')'}
                d="M-11.314 -4 A12 12 0 0 1 -2.193 -11.798 L2.309 -4 Z"
                stroke="var(--bg)"
                strokeWidth=".55"
                fill="var(--green)"
              />
            ))}
          </svg>
          AnalogMeter
        </header>}
        {starting && <FilmStart />}
        <div className={styles.source}>
          {!starting && <FilmButton />}
          <nav className={styles.modes} aria-label={t.mode}>
            <button aria-pressed={mode === 'manual'} onClick={() => {
              setMode('manual')
              endSession()
            }}>
              {t.manual}
            </button>
            <button aria-pressed={camera} onClick={() => setMode('camera')}>
              {starting && <ControlIcon name="camera" size={22} />}
              {t.camera}
            </button>
          </nav>
        </div>
        {showLog && <MeterLog log={log} close={() => setShowLog(false)} />}
        {starting ? null : camera ? (
          <CameraPreview
            current={reading}
            onRead={receiveReading}
            record={record}
            phoneAperture={phoneAperture}
            onSessionEnd={endSession}
          />
        ) : (
          <ManualMeter value={manual} change={setManual} />
        )}
      </section>
      <main className={styles.rightPanel}>
        <ComboPairsList
          selection={selection}
          setSelection={setSelection}
          pairs={pairs}
          ev={ev}
          reading={reading}
          starting={starting}
          camera={camera}
          phoneAperture={phoneAperture}
          onPhoneApertureChange={phoneSupported ? setPhoneAperture : undefined}
          onLogClick={() => setShowLog(true)}
        />
        {!starting && <footer className={styles.dialStack}>
          {zone === undefined ? (
            <ECDial value={state.ec} onChange={state.setEC} />
          ) : (
            <small>
              {t.zone} {ZONE_ROMAN[zone]} ({zone - 5 > 0 ? '+' : ''}
              {zone - 5} EV), {t.pausedEC}
            </small>
          )}
        </footer>}
      </main>
    </div>
  )
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  )
}
