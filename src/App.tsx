import { useEffect, useState } from 'react'
import { CameraPreview } from './components/CameraPreview/CameraPreview'
import { ManualMeter } from './components/ManualMeter'
import { ComboPairsList } from './components/ComboPairs/ComboPairsList'
import { ISODial } from './components/Dials/ISODial'
import { ECDial } from './components/Dials/ECDial'
import { PresetPanel } from './components/Presets/PresetPanel'
import { AppStateProvider } from './state/appState'
import { useAppState } from './state/context'
import { useMeterLog } from './state/useMeterLog'
import { MeterLog } from './components/MeterLog'
import { ZONE_ROMAN } from './types'
import { activePair, applyHighlight, exposureEV, generateCombos, sortByPriority } from './lib/exposure-engine'
import styles from './App.module.css'

function AppShell() {
  const state = useAppState()
  const [camera, setCamera] = useState(false)
  const [aperture, setAperture] = useState<number | null>(null)
  const [manual, setManual] = useState(12)
  const [reading, setReading] = useState<number | null>(null)
  const [panel, setPanel] = useState<'save' | 'load' | null>(null)
  const zone = camera && state.zoneSysEnabled ? state.selectedZone : undefined
  const raw = camera ? reading : manual
  const ev = raw === null ? null : exposureEV(raw, state.iso, state.ec, zone)
  const log = useMeterLog()
  const [showLog, setShowLog] = useState(false)
  function combinations(value: number) {
    return sortByPriority(applyHighlight(generateCombos(value), state.priorityF, state.prioritySS))
  }
  const pairs = ev === null ? [] : combinations(ev)

  function record(id: number, stops: number, absolute: number | null) {
    const pair = absolute === null ? null : activePair(
      combinations(exposureEV(absolute, state.iso, state.ec, zone)), aperture)
    const mode = zone === undefined
      ? state.focalLength35mm + ' mm · EC ' + state.ec
      : 'Spot → Zone ' + ZONE_ROMAN[zone]
    const label = absolute === null ? stops.toFixed(1) + ' stops vs 18%' : '≈ ' + absolute.toFixed(1) + ' EV₁₀₀'
    const settings = pair ? pair.apertureLabel + ' · ' + pair.shutterLabel : absolute === null ? 'Relative only' : 'Out of range'
    log.update({ id, value: label + ' · ISO ' + state.iso, detail: mode + ' · ' + settings })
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
          <button
            aria-pressed={!camera}
            onClick={() => {
              setCamera(false)
              setReading(null)
            }}
          >
            Manual EV
          </button>
          <button aria-pressed={camera} onClick={() => setCamera(true)}>
            Camera
          </button>
          <button onClick={() => setShowLog(true)}>Log</button>
        </nav>
        {showLog && <MeterLog log={log} close={() => setShowLog(false)} />}
        {camera ? (
          <CameraPreview onRead={setReading} record={record} />
        ) : (
          <ManualMeter value={manual} change={setManual} />
        )}
      </section>
      <main className={styles.rightPanel}>
        <ComboPairsList
          aperture={aperture}
          setAperture={setAperture}
          pairs={pairs}
          ev={ev}
          priorityF={state.priorityF}
          prioritySS={state.prioritySS}
          onChangePriority={state.setPriority}
          presetCount={state.presets.length}
          onSaveClick={() => setPanel('save')}
          onLoadClick={() => setPanel('load')}
          theme={state.theme}
          onThemeChange={state.setTheme}
        />
        <footer className={styles.dialStack}>
          <ISODial value={state.iso} onChange={state.setISO} />
          {zone === undefined ? (
            <ECDial value={state.ec} onChange={state.setEC} />
          ) : (
            <small>
              Zone placement {zone - 5 > 0 ? '+' : ''}
              {zone - 5} EV · EC paused
            </small>
          )}
        </footer>
        {panel && (
          <PresetPanel
            onLoad={(id) => {
              setAperture(null)
              state.loadPreset(id)
            }}
            mode={panel}
            onClose={() => setPanel(null)}
          />
        )}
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
