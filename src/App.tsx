import type { Conditions } from './state/appState'
import { ControlIcon } from './components/ControlIcon'
import { logEntry } from './i18n/log'
import { useLocale } from './i18n/context'
import { useCallback, useEffect, useState } from 'react'
import { CameraPreview } from './components/CameraPreview/CameraPreview'
import { MeterTabs, MeterSettings, type MeterTab } from './components/CameraPreview/MeterTabs'
import panel from './components/CameraPreview/CameraTabs.module.css'
import { ManualMeter } from './components/ManualMeter'
import { ComboPairsList } from './components/ComboPairs/ComboPairsList'
import { FilmStart, FilmButton } from './components/FilmSpeed'
import { ECDial } from './components/Dials/ECDial'
import type { CameraReading, ReadingSource } from './lib/camera'
import { AppStateProvider } from './state/appState'
import { useAppState } from './state/context'
import { useMeterLog, type Snapshot } from './state/useMeterLog'
import { MeterLog } from './components/MeterLog'
import { sameGear, sameRange } from './state/presets'
import { savedExposure } from './lib/saved-exposure'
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
  const receiveReading = useCallback((next: CameraReading | null) => {
    setReading(previous => {
      if (previous?.live && next?.live && previous.ev === next.ev &&
          previous.stops === next.stops && previous.source === next.source &&
          previous.needsAperture === next.needsAperture) return previous
      return next
    })
  }, [])
  const zone = camera && state.zoneSysEnabled ? state.selectedZone : undefined
  const raw = mode === 'manual' ? manual : reading?.ev ?? null
  const ev = raw === null ? null : exposureEV(raw, state.ei, state.ec, zone) - state.gear.nd
  const log = useMeterLog()
  const [showLog, setShowLog] = useState(false)
  function combinations(value: number, { gear, priorityF, prioritySS }: Conditions = state) {
    return sortByPriority(applyHighlight(generateCombos(value, gear), priorityF, prioritySS))
  }
  const pairs = ev === null ? [] : combinations(ev)

  // Finishing setup supplies its whole draft synchronously. Later reference-only
  // edits reuse those conditions even if the live dials have changed.
  function record(id: number, stops: number, absolute: number | null, source: ReadingSource) {
    let conditions: Conditions = state
    function write(value: number | null, replaceOnly: boolean, origin: ReadingSource) {
      const { gear, iso, expiry, ei } = conditions
      const pair = value === null ? null : activePair(
        combinations(exposureEV(value, ei, state.ec, zone) - gear.nd, conditions),
        !sameRange(conditions.priorityF, state.priorityF) || !sameRange(conditions.prioritySS, state.prioritySS) ? null : selection, gear.hold)
      const capture: Snapshot = {
        gear,
        id, stops, ev: value, source: origin, pair,
        iso, ei: expiry ? ei : undefined, nd: gear.nd,
        area: zone === undefined ? { mm: state.focalLength35mm, ec: state.ec, portrait: state.portrait } : { zone },
      }
      log.update({ ...logEntry(capture), capture }, replaceOnly)
    }
    write(absolute, false, source)
    return (value: number | null, next: ReadingSource, setup?: Conditions) => {
      if (setup) conditions = setup
      write(value, true, next)
    }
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

  const source = (
    <div className={styles.source}>
      <nav className={styles.modes} aria-label={t.mode}>
        <button aria-pressed={mode === 'manual'} onClick={() => {
          setMode('manual')
          setReading(null)
        }}>
          {t.manual}
        </button>
        <button aria-pressed={camera} onClick={() => setMode('camera')}>
          {starting && <ControlIcon name="camera" size={22} />}
          {t.camera}
        </button>
      </nav>
    </div>
  )
  function selectPair(value: number | null, hold = state.gear.hold) {
    setSelection(value)
    if (!reading?.heldId || value === null) return
    const entry = log.rows.find(row => row.id === reading.heldId)
    const capture = entry?.capture
    // Selecting a combination is separate from changing the film or the metering conditions.
    if (!entry || !capture || capture.iso !== state.iso || !sameGear({ ...capture.gear, hold: state.gear.hold }, state.gear)) return
    const choice = { hold, value }
    if (savedExposure({ ...entry, choice }, capture)?.ev === ev) log.choose(entry.id, choice)
  }

  const combinationsPanel = (
    <ComboPairsList
      selection={selection}
      setSelection={selectPair}
      pairs={pairs}
      ev={ev}
      reading={reading}
      starting={starting}
      camera={camera}
      onLogClick={() => setShowLog(true)}
    />
  )

  if (camera) return (
    <div className={styles.app} data-meter>
      <CameraPreview current={reading} onRead={receiveReading} record={record}
        source={source} log={log} clearSelection={() => setSelection(null)}>
        {combinationsPanel}
      </CameraPreview>
    </div>
  )

  if (!starting) return (
    <div className={styles.app} data-meter>
      <section className={styles.leftPanel}>
        {source}
        <ManualMeter value={manual} change={setManual} />
      </section>
      <ManualPanel log={log} clearSelection={() => setSelection(null)}>{combinationsPanel}</ManualPanel>
    </div>
  )

  return (
    <div className={styles.launch}>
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
        <FilmStart />
        {source}
        {showLog && <MeterLog log={log} close={() => setShowLog(false)} />}
      </section>
      <main className={styles.rightPanel}>
        {combinationsPanel}
      </main>
    </div>
  )
}

function ManualPanel({ log, clearSelection, children }: {
  log: ReturnType<typeof useMeterLog>
  clearSelection: () => void
  children: React.ReactNode
}) {
  const { t } = useLocale()
  const state = useAppState()
  const [tab, setTab] = useState<MeterTab>('meterTab')
  const [dirty, setDirty] = useState(false)
  const [version, setVersion] = useState(0)
  function select(next: MeterTab) {
    setTab(next)
    document.getElementById('tab-' + next)?.focus({ preventScroll: true })
  }
  function finish() {
    setDirty(false)
    setVersion(v => v + 1)
    select('meterTab')
  }
  return (
    <MeterTabs tab={tab} select={select} latest={log.rows[0]?.capture}
      setupRequest={version} cancelSettings={finish}
      settings={<MeterSettings key={version} clearSelection={clearSelection} close={finish}
        inline={{ onDirty: setDirty, editing: false, ready: true, finish, render: () => null }} />}
      log={<MeterLog log={log} />}
      meterTab={dirty ? (
        <div className={panel.setup}>
          <p>{t.pendingSetup}</p>
          <button className={panel.primary} onClick={() => select('settings')}>{t.settings}</button>
        </div>
      ) : <>
        {children}
        <footer className={panel.actions}>
          <ECDial value={state.ec} onChange={state.setEC} />
          <FilmButton />
        </footer>
      </>} />
  )
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  )
}
