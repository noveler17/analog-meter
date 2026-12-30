import type { Conditions } from './state/appState'
import { BrowseSummary, MeterAdjustment, MeterControls, RecalledPairs } from './components/MeterControls'
import { useRecall } from './state/useRecall'
import { useManualHistory } from './state/useManualHistory'
import type { Gear } from './lib/gear'
import { logEntry } from './i18n/log'
import { useLocale } from './i18n/context'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CameraPreview } from './components/CameraPreview/CameraPreview'
import { MeterTabs, MeterSettings, type MeterTab } from './components/CameraPreview/MeterTabs'
import panel from './components/CameraPreview/CameraTabs.module.css'
import { ManualMeter } from './components/ManualMeter'
import { ComboPairsList } from './components/ComboPairs/ComboPairsList'
import type { CameraReading, ReadingSource } from './lib/camera'
import { AppStateProvider } from './state/appState'
import { readJSON, useSaveOnChange } from './state/storage'
import { useAppState } from './state/context'
import { useMeterLog, type Snapshot } from './state/useMeterLog'
import { MeterLog } from './components/MeterLog'
import { sameGear, sameRange } from './state/presets'
import { savedExposure } from './lib/saved-exposure'
import { activePair, applyHighlight, exposureEV, generateCombos, sortByPriority } from './lib/exposure-engine'
import styles from './App.module.css'

type Mode = 'manual' | 'camera'
type PairSelection = { hold: Gear['hold']; value: number | null }
type Session = { mode: Mode; ev: number; selections: Partial<Record<Mode, PairSelection>> }

function restoreSession(): Session {
  const last = readJSON('analog-meter:session') as Partial<Session> | null
  const ev = last?.ev
  const selections: Session['selections'] = {}
  for (const mode of ['manual', 'camera'] as const) {
    const pair = last?.selections?.[mode]
    if (pair && (pair.hold === 'aperture' || pair.hold === 'shutter') &&
        (pair.value === null || (Number.isFinite(pair.value) && pair.value > 0))) selections[mode] = pair
  }
  return {
    mode: last?.mode === 'camera' ? 'camera' : 'manual',
    ev: typeof ev === 'number' && ev >= -4 && ev <= 20 && Number.isInteger(ev * 3) ? ev : 12,
    selections,
  }
}

// The visible viewport can be shorter than the CSS layout viewport.
// Never infer drawable space from screen.height or count the insets here.
function useVisibleViewport() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const viewport = window.visualViewport
    if (!viewport) return
    const resize = () => {
      if (viewport.scale !== 1 || viewport.height <= 0) return
      // On resume innerHeight can lag the visible bounds. Use one coordinate
      // system for the shell and its fixed dialogs, leaving normal sizing to CSS.
      const top = Math.max(0, viewport.offsetTop)
      const height = viewport.height
      const matchesRoot = element.parentElement?.clientHeight === Math.round(height)
      element.style.setProperty('--visible-top', top ? top + 'px' : '')
      element.style.setProperty('--visible-height', matchesRoot ? '' : height + 'px')
    }
    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pageshow', resize)
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    document.addEventListener('visibilitychange', resize)
    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('pageshow', resize)
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
      document.removeEventListener('visibilitychange', resize)
    }
  }, [])
  return ref
}

function AppShell() {
  const viewport = useVisibleViewport()
  const { t } = useLocale()
  const state = useAppState()
  const [session, setSession] = useState(restoreSession)
  const { mode, ev: manual, selections } = session
  const [tab, selectTab] = useState<MeterTab>('meterTab')
  const [filter, setFilter] = useState<Mode>(mode)
  const selectedMode = tab === 'log' ? filter : mode
  function setTab(next: MeterTab) {
    if (next === 'log' && tab !== 'log') setFilter(mode)
    selectTab(next)
  }
  const camera = mode === 'camera'
  const choice = selections[mode]
  const selection = choice?.hold === state.gear.hold ? choice.value : null
  useSaveOnChange('analog-meter:session', JSON.stringify(session))
  function setSelection(value: number | null, hold = state.gear.hold) {
    setSession(prev => ({ ...prev, selections: { ...prev.selections, [mode]: { hold, value } } }))
  }
  function switchMode(next: Mode) {
    if (mode === next) return
    const hold = selections[next]?.hold ?? state.gear.hold
    if (hold !== state.gear.hold) state.setPriority(state.priorityF, state.prioritySS, { ...state.gear, hold })
    setReading(null)
    setSession({ ...session, mode: next, selections: { ...selections, [mode]: { hold: state.gear.hold, value: selection } } })
  }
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
  const manualLog = useMeterLog(true)
  const history = selectedMode === 'camera' ? log : manualLog
  const playback = useRecall(camera ? log : manualLog)
  const restore = useRef<number>()
  function chooseMode(next: Mode) {
    if (tab === 'log') {
      if (next !== filter) restore.current = undefined
      setFilter(next)
    } else if (next !== mode) {
      playback.recall()
      switchMode(next)
    }
  }
  const layout = {
    tab, setTab, playback, restore, history,
    entries: <MeterLog key={selectedMode} log={history} restore={restore} open={id => {
      switchMode(selectedMode)
      playback.recall(id)
      setTab('meterTab')
      document.getElementById('tab-meterTab')?.focus({ preventScroll: true })
    }} />,
  }
  function combinations(value: number, { gear, priorityF, prioritySS }: Conditions = state) {
    return sortByPriority(applyHighlight(generateCombos(value, gear), priorityF, prioritySS))
  }
  const pairs = ev === null ? [] : combinations(ev)

  // Finishing setup supplies its whole draft synchronously. Later reference-only
  // edits reuse those conditions even if the live dials have changed.
  function record(id: number, stops: number, absolute: number | null, source: ReadingSource, mm: number) {
    let conditions: Conditions = state
    function write(value: number | null, replaceOnly: boolean, origin: ReadingSource) {
      const { gear, iso, expiry, ei } = conditions
      const pair = value === null ? null : activePair(
        combinations(exposureEV(value, ei, state.ec, zone) - gear.nd, conditions),
        !sameRange(conditions.priorityF, state.priorityF) || !sameRange(conditions.prioritySS, state.prioritySS) ? null : selection, gear.hold)
      const capture: Snapshot = {
        gear,
        id, stops, ev: value, source: origin, pair,
        iso, expiry, ei: expiry || ei !== iso ? ei : undefined, nd: gear.nd,
        area: zone === undefined ? { mm, ec: state.ec, portrait: state.portrait } : { zone },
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
      <nav className={styles.modes} aria-label={tab === 'log' ? t.meterLog : t.mode}>
        <button aria-label={t.manual} aria-pressed={selectedMode === 'manual'} onClick={() => chooseMode('manual')}>
          {t.manualMode}
        </button>
        <button aria-pressed={selectedMode === 'camera'} onClick={() => chooseMode('camera')}>
          {t.camera}
        </button>
      </nav>
    </div>
  )
  function selectPair(value: number | null, hold = state.gear.hold) {
    setSelection(value, hold)
    if (!reading?.heldId || value === null) return
    const entry = log.rows.find(row => row.id === reading.heldId)
    const capture = entry?.capture
    // Selecting a combination is separate from changing the film or the metering conditions.
    if (!entry || !capture || capture.iso !== state.iso || (capture.ei ?? capture.iso) !== state.ei ||
        !sameGear({ ...capture.gear, hold: state.gear.hold }, state.gear)) return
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
    />
  )

  const capture: Omit<Snapshot, 'id'> & { ev: number } = {
    iso: state.iso, expiry: state.expiry, ei: state.expiry || state.manualEI ? state.ei : undefined, ev: manual, source: 'manual',
    gear: state.gear, nd: state.gear.nd, area: { ec: state.ec }, stops: 0,
    pair: activePair(pairs, selection, state.gear.hold),
  }
  return (
    <div ref={viewport} className={styles.viewport}>
      <div className={styles.app} data-meter data-hand={state.leftHand ? 'left' : 'right'}>
        {camera ? <CameraPreview {...layout} current={reading} onRead={receiveReading} record={record}
          source={source} log={log} clearSelection={() => setSelection(null)}>
          {combinationsPanel}
        </CameraPreview> : <ManualPanel {...layout} log={manualLog} capture={capture} source={source} clearSelection={() => setSelection(null)}
          change={ev => setSession(prev => ({ ...prev, ev }))}>{combinationsPanel}</ManualPanel>}
      </div>
    </div>
  )
}

function ManualPanel({ tab, setTab, log, playback, restore, history, entries, source, capture, change, clearSelection, children }: {
  tab: MeterTab
  setTab: (tab: MeterTab) => void
  log: ReturnType<typeof useMeterLog>
  playback: ReturnType<typeof useRecall>
  history: ReturnType<typeof useMeterLog>
  restore: React.MutableRefObject<number | undefined>
  entries: React.ReactNode
  source: React.ReactNode
  capture: Omit<Snapshot, 'id'> & { ev: number }
  change: (ev: number) => void
  clearSelection: () => void
  children: React.ReactNode
}) {
  const { t } = useLocale()
  const { flush, setDragging } = useManualHistory(capture, log.update)
  const { review, recall } = playback
  const [dirty, setDirty] = useState(false)
  const [version, setVersion] = useState(0)
  function select(next: MeterTab) {
    if (next === 'log') {
      flush()
      restore.current = review?.id
    }
    if (next !== 'meterTab') {
      setDragging(false)
      recall()
    }
    setTab(next)
    document.getElementById('tab-' + next)?.focus({ preventScroll: true })
  }
  function finish() {
    setDirty(false)
    setVersion(v => v + 1)
    select('meterTab')
  }
  return (
    <>
      <section className={styles.leftPanel} data-browse={tab !== 'meterTab' || undefined}>
        <MeterControls filtering={tab === 'log'} review={review} source={source} status={review &&
          <button className={styles.recalled} onClick={() => recall()}
            aria-label={review.label + ', ' + t.release}>{review.label} ×</button>} />
        {tab === 'meterTab' ? <>
          <ManualMeter value={review?.capture.ev ?? capture.ev} change={review?.setEV ?? change}
            setDragging={setDragging} summary={review?.label} />
          <MeterAdjustment review={review} />
        </> :
          <BrowseSummary settings={tab === 'settings'} count={history.rows.length} latest={history.rows[0]?.id} />}
      </section>
      <MeterTabs tab={tab} select={select} latestId={history.rows[0]?.id}
        setupRequest={version} cancelSettings={finish}
        settings={<MeterSettings key={version} clearSelection={clearSelection} close={finish}
          inline={{ onDirty: setDirty, editing: false, ready: true, finish, render: () => null }} />}
        log={entries}
        meterTab={dirty && !review ? (
          <div className={panel.setup}>
            <p>{t.pendingSetup}</p>
            <button className={panel.primary} onClick={() => select('settings')}>{t.settings}</button>
          </div>
        ) : <>
          {review ? <RecalledPairs review={review} /> : children}
        </>} />
    </>
  )
}

export default function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  )
}
