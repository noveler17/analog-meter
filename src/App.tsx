import { useCallback, useEffect, useState } from 'react'
import { CameraPreview } from './components/CameraPreview/CameraPreview'
import { ManualMeter } from './components/ManualMeter'
import { ComboPairsList } from './components/ComboPairs/ComboPairsList'
import { ISODial } from './components/Dials/ISODial'
import { ECDial } from './components/Dials/ECDial'
import type { CameraReading, ReadingSource } from './lib/camera'
import { AppStateProvider } from './state/appState'
import { useAppState } from './state/context'
import { useMeterLog } from './state/useMeterLog'
import { MeterLog } from './components/MeterLog'
import { ZONE_ROMAN } from './types'
import { activePair, formatRelativeLight, applyHighlight, exposureEV, generateCombos, sortByPriority } from './lib/exposure-engine'
import styles from './App.module.css'

function AppShell() {
  const state = useAppState()
  const [camera, setCamera] = useState(false)
  const [selection, setSelection] = useState<number | null>(null)
  const [manual, setManual] = useState(12)
  const [reading, setReading] = useState<CameraReading | null>(null)
  const [phoneAperture, setPhoneAperture] = useState<number>()
  const [connected, setConnected] = useState(false)
  const cameraReady = useCallback(() => setConnected(true), [])
  const endSession = useCallback(() => {
    setConnected(false)
    setPhoneAperture(undefined)
    setReading(null)
  }, [])
  const zone = camera && state.zoneSysEnabled ? state.selectedZone : undefined
  const raw = camera ? reading?.ev ?? null : manual
  const ev = raw === null ? null : exposureEV(raw, state.iso, state.ec, zone) - state.gear.nd
  const log = useMeterLog()
  const [showLog, setShowLog] = useState(false)
  function combinations(value: number) {
    return sortByPriority(applyHighlight(generateCombos(value, state.gear), state.priorityF, state.prioritySS))
  }
  const pairs = ev === null ? [] : combinations(ev)

  // Reference edits belong to the exposure as captured, even after a dial change.
  function record(id: number, stops: number, absolute: number | null, source: ReadingSource) {
    const mode = zone === undefined
      ? state.focalLength35mm + ' mm, EC ' + state.ec
      : 'Spot → Zone ' + ZONE_ROMAN[zone]
    function write(value: number | null, replaceOnly: boolean, origin: ReadingSource) {
      const pair = value === null ? null : activePair(
        combinations(exposureEV(value, state.iso, state.ec, zone) - state.gear.nd), selection, state.gear.hold)
      const label = value === null ? formatRelativeLight(stops) : '≈ ' + value.toFixed(1) + ' EV₁₀₀'
      const settings = pair ? pair.apertureLabel + ', ' + pair.shutterLabel : value === null ? 'Relative only' : 'Out of range'
      const nd = state.gear.nd ? ', ND ' + state.gear.nd : ''
      const method = origin === 'camera' ? 'Camera estimate' : origin === 'reference' ? 'Reference estimate' : ''
      log.update({ id, value: label + ', ISO ' + state.iso, detail: [method, mode + nd, settings].filter(Boolean).join(', ') }, replaceOnly)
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
    <div className={styles.app}>
      <section className={styles.leftPanel}>
        <header className={styles.brand}>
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
        </header>
        <nav className={styles.modes} aria-label="Meter mode">
          <button aria-pressed={!camera} onClick={() => {
            setCamera(false)
            endSession()
          }}>
            Manual EV
          </button>
          <button aria-pressed={camera} onClick={() => setCamera(true)}>Camera</button>
        </nav>
        {showLog && <MeterLog log={log} close={() => setShowLog(false)} />}
        {camera ? (
          <CameraPreview
            onRead={setReading}
            record={record}
            phoneAperture={phoneAperture}
            onReady={cameraReady}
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
          camera={camera}
          phoneAperture={phoneAperture}
          onPhoneApertureChange={connected ? setPhoneAperture : undefined}
          onLogClick={() => setShowLog(true)}
        />
        <footer className={styles.dialStack}>
          <ISODial value={state.iso} onChange={state.setISO} />
          {zone === undefined ? (
            <ECDial value={state.ec} onChange={state.setEC} />
          ) : (
            <small>
              Zone {ZONE_ROMAN[zone]} ({zone - 5 > 0 ? '+' : ''}
              {zone - 5} EV), EC paused
            </small>
          )}
        </footer>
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
