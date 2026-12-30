import type { Conditions } from '../../state/appState'
import type { useRecall } from '../../state/useRecall'
import type { Messages } from '../../i18n/en'
import { useLocale } from '../../i18n/context'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { meterPhoto, supportsPhoto } from '../../lib/photo-meter'
import { nativeCamera } from '../../lib/native-camera'
import { dimensions, type Preview, watchCamera, sampleFrame, spotLight, exposureSettings, type CameraReading, type ReadingSource } from '../../lib/camera'
import { changedExposure, estimateEV100, withLens } from '../../lib/camera-exposure'
import { ZONE_ROMAN } from '../../types'
import { clipping, formatRelativeLight, previewStops, classifyZoneByEV } from '../../lib/exposure-engine'
import { filmFrame, sampleRect, type Point } from '../../lib/geometry'
import { SpotMeter } from '../ZoneSystem/SpotMeter'
import { ZoneBar } from '../ZoneSystem/ZoneBar'
import { FocalDial } from '../Dials/FocalDial'
import { useAppState } from '../../state/context'
import { getMainFocalMm } from '../../lib/devices'
import { ReferenceForm } from './ReferenceForm'
import { MeterTabs, MeterSettings, type MeterTab } from './MeterTabs'
import { usePhoneLens } from './usePhoneLens'
import { Shutter } from './Shutter'
import { ControlIcon } from '../ControlIcon'
import { CameraSetup } from './CameraSetup'
import { BrowseSummary, MeterAdjustment, MeterControls, RecalledPairs } from '../MeterControls'
import { Group } from '../ComboPairs/SettingsModal'
import type { useMeterLog } from '../../state/useMeterLog'
import app from '../../App.module.css'
import panel from './CameraTabs.module.css'
import styles from './CameraPreview.module.css'

function frameSize(ratio: number, zoom = 1, aspect = ratio) {
  // Express the crop in a source image 100 units tall, then fit the source to the preview.
  const { width, height } = sampleRect(100 * ratio, 100, zoom, undefined, aspect)
  return {
    width: `min(${width / ratio}cqw, ${width}cqh)`,
    height: `min(${height}cqh, ${height / ratio}cqw)`,
  }
}

type Reading = {
  id: number
  raw: number
  photo: boolean
  sensor: ReturnType<typeof exposureSettings>['sensor']
  light: number
  average: number
  settings: ReturnType<typeof exposureSettings>['sensor']
  image?: HTMLCanvasElement
  estimate: number | null
  revise: (value: number | null, source: ReadingSource, setup?: Conditions) => void
}
type Probe = { point: Point; delta: number }
type Props = {
  tab: MeterTab
  setTab: (tab: MeterTab) => void
  current: CameraReading | null
  source: ReactNode
  children: ReactNode
  log: ReturnType<typeof useMeterLog>
  playback: ReturnType<typeof useRecall>
  history: ReturnType<typeof useMeterLog>
  restore: React.MutableRefObject<number | undefined>
  entries: ReactNode
  clearSelection: () => void
  onRead: (reading: CameraReading | null) => void
  record: (id: number, stops: number, absolute: number | null, source: ReadingSource, mm: number) => Reading['revise']
}

function readingFor(stops: number, estimate: number | null, offset: number | null, live: boolean,
  settings: Reading['settings'], photo = false): CameraReading {
  const needsAperture = !!settings.seconds && !!settings.iso && settings.aperture === null
  if (offset !== null) return { stops, ev: stops + offset, source: 'reference', live, needsAperture }
  return { stops, ev: estimate, source: estimate === null ? 'relative' : photo ? 'photo' : 'camera', live, needsAperture }
}

type CameraError = 'disconnected' | 'paused' | 'unsupported' | 'insecure' |
  'denied' | 'nativeDenied' | 'missing' | 'unavailable' | 'frameError'

function describe(t: Messages, { stops, ev }: CameraReading) {
  return ev === null ? formatRelativeLight(stops, t.relativeUnit) : ev.toFixed(1) + ' EV₁₀₀'
}

function describeSpan(t: Messages, probes: Probe[], latitude: number) {
  if (!probes.length) return t.anotherSpot
  const stops = [0, ...probes.map(probe => probe.delta)]
  const span = Math.round((Math.max(...stops) - Math.min(...stops)) * 10) / 10
  const summary = t.span(stops.length, span.toFixed(1))
  if (!latitude) return summary
  return summary + ', ' + (span > latitude ? t.over((span - latitude).toFixed(1)) : t.within)
}

export function CameraPreview({ tab: activeTab, setTab, current, onRead, record, source, children, log, playback, restore, history, entries, clearSelection }: Props) {
  const { t } = useLocale()
  const state = useAppState()
  const { zoneSysEnabled: zone, focalLength35mm: requestedMm, device } = state
  const video = useRef<Preview | null>(null)
  const attach = useCallback((node: Preview | null) => { video.current = node }, [])
  const pending = useRef<symbol>()
  const supported = nativeCamera || typeof navigator.mediaDevices?.getUserMedia === 'function'
  const aspect = state.portrait ? 2 / 3 : 3 / 2
  const { lens, observe, remember, reset: resetLens } = usePhoneLens()
  const [setupRequest, setSetupRequest] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [ratio, setRatio] = useState(4 / 3)
  const liveFrame = filmFrame(getMainFocalMm(device), ratio, aspect, requestedMm)
  const { mm, zoom } = liveFrame
  function resize() {
    const stream = video.current
    if (!stream) return
    const [width, height] = dimensions(stream)
    if (width && height) setRatio(width / height)
  }
  const [ready, setReady] = useState(false)
  const [suspended, setSuspended] = useState(false)
  const [retryResume, setRetryResume] = useState(false)
  const connection = useRef<ReturnType<typeof watchCamera>>()
  const [error, setError] = useState<CameraError | ''>('')
  const { recall, review } = playback
  const [calibrating, setCalibrating] = useState(false)
  const cameraNeeded = activeTab === 'meterTab' || (activeTab === 'settings' && calibrating)
  const shown = activeTab === 'meterTab' ? review : undefined
  const reviewing = !!shown
  const [transient, setTransient] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<ReturnType<typeof clipping> | 'waiting'>('')
  const [spot, setSpot] = useState<Point>()
  const [reading, setReading] = useState<Reading | null>(null)
  const [reference, setReference] = useState<{ offset: number; settings: Reading['settings'] } | null>(null)
  const offset = reference?.offset ?? null
  const [expired, setExpired] = useState(false)
  const [editor, setEditor] = useState<'meterTab' | 'settings'>()

  const [compare, setCompare] = useState(false)
  const [probes, setProbes] = useState<Probe[]>([])
  const frozen = useRef<HTMLCanvasElement>(null)

  const clearMeasurement = useCallback(() => {
    pending.current = undefined
    setTransient(false)
    setCompare(false)
    setProbes([])
    setBusy(false)
    setEditor(undefined)
    setSpot(undefined)
    setReading(null)
    setNotice('')
    onRead(null)
  }, [onRead])

  const endSession = useCallback((message: CameraError) => {
    clearMeasurement()
    setReady(false)
    setSuspended(false)
    setRetryResume(false)
    resetLens()
    setExpired(false)
    setError(message)
    setReference(null)
  }, [clearMeasurement, resetLens])

  useEffect(() => {
    if (!cameraNeeded || error) return
    let started = false
    connection.current = watchCamera(video.current!, resize, {
      suspend() {
        pending.current = undefined
        setBusy(false)
        setSuspended(true)
        setRetryResume(false)
      },
      ready() {
        started = true
        setReady(true)
        setSuspended(false)
        setRetryResume(false)
      },
      interrupted: endSession,
      failed(err) {
        if (started) {
          setRetryResume(true)
          return
        }
        if (!supported) endSession(window.isSecureContext ? 'unsupported' : 'insecure')
        else if (err instanceof DOMException && err.name === 'NotAllowedError') {
          endSession(nativeCamera ? 'nativeDenied' : 'denied')
        } else if (err instanceof DOMException && err.name === 'NotFoundError') {
          endSession('missing')
        } else endSession('unavailable')
      },
    })
    return () => {
      connection.current?.dispose()
      connection.current = undefined
      pending.current = undefined
      setReady(false)
      setBusy(false)
      setSuspended(false)
      setRetryResume(false)
    }
  }, [cameraNeeded, error, endSession, supported])

  useLayoutEffect(() => {
    if (activeTab !== 'settings' && editor !== 'settings') setCalibrating(false)
    if (!cameraNeeded && !reading) {
      setNotice('')
      onRead(null)
    }
  }, [activeTab, editor, cameraNeeded, reading, onRead])

  useLayoutEffect(() => {
    if (suspended && !reading) onRead(null)
  }, [suspended, reading, onRead])

  // Frame size only affects the average, never the spot sample.
  const frame = zone ? null : mm
  const sourceRatio = zone ? null : ratio
  useLayoutEffect(clearMeasurement, [frame, sourceRatio, aspect, clearMeasurement])

  useEffect(() => {
    if (!cameraNeeded || !ready || suspended || reading || busy) return
    let stopped = false
    async function sample() {
      try {
        const { settings } = observe(video.current!)
        if (reference && changedExposure(reference.settings, settings)) {
          setReference(null)
          setExpired(true)
          onRead(null)
          return
        }
        const target = zone ? (spot ?? { x: 0.5, y: 0.5 }) : undefined
        const { light, estimate } = await sampleFrame(video.current!, zoom, target, true, settings, aspect)
        if (stopped || pending.current) return
        const warning = clipping(light)
        setNotice(warning)
        const next = warning ? null : readingFor(previewStops(light), estimate, offset, true, settings)
        onRead(next)
      } catch {
        if (stopped || pending.current) return
        setNotice('waiting')
        onRead(null)
      }
    }
    if (!notice) void sample()
    const timer = window.setInterval(sample, 350)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [cameraNeeded, ready, suspended, reading, busy, notice, zoom, aspect, zone, spot, offset, reference, observe, lens.aperture, onRead])

  useLayoutEffect(() => {
    if (!compare || !reading?.image || !frozen.current) return
    const canvas = frozen.current
    canvas.width = reading.image.width
    canvas.height = reading.image.height
    canvas.getContext('2d')?.drawImage(reading.image, 0, 0)
  }, [compare, reading, reviewing, suspended])

  async function measure(target?: Point, forReference = false, brief = false) {
    if (!ready || suspended || !video.current) return
    // A manual hold can be the first usable sample after clipping.
    recall()
    if (!forReference) setTab('meterTab')
    setTransient(brief)
    const id = Symbol()
    pending.current = id
    setCompare(false)
    setProbes([])
    setSpot(target)
    setEditor(undefined)
    setBusy(true)
    setNotice('')
    setReading(null)
    onRead(null)
    try {
      const preview = video.current
      const { sensor, settings } = observe(preview)
      const stale = reference && changedExposure(reference.settings, settings)
      if (stale) {
        setReference(null)
        setExpired(true)
      }
      // Start the fallback synchronously to preserve the tap, even if the
      // camera is temporarily interrupted while producing the still.
      const usePhoto = preview instanceof HTMLVideoElement && !brief && !forReference && (!reference || stale)
        && !(sensor.iso && sensor.seconds && sensor.aperture)
      const [fallback, shot] = await Promise.all([
        sampleFrame(preview, zoom, target, false, settings, aspect),
        usePhoto ? meterPhoto(preview, zoom, target, aspect, () => pending.current !== id) : undefined,
      ])
      const { image, light, average, estimate } = shot ?? fallback
      if (pending.current !== id) return
      const warning = clipping(light)
      if (warning) {
        setNotice(warning)
        return
      }
      const raw = previewStops(light)
      const timestamp = Date.now()
      if (shot && shot.settings.aperture >= 0.7 && shot.settings.aperture <= 32) {
        remember(shot.settings.aperture, true, true)
      }
      const measured = shot?.settings ?? settings
      const next = readingFor(raw, estimate, stale ? null : offset, false, measured, !!shot)
      const revise = brief ? () => {} : record(timestamp, raw, next.ev, next.source, mm)
      setReading({ id: timestamp, raw, image, photo: !!shot, sensor: shot?.settings ?? sensor, light, average, settings: measured, estimate, revise })
      if (forReference) setEditor('settings')
      onRead(brief ? next : { ...next, heldId: timestamp })
    } catch {
      if (pending.current === id) {
        endSession('frameError')
      }
    } finally {
      if (pending.current === id) {
        pending.current = undefined
        setBusy(false)
      }
    }
  }

  function comparePoint(point: Point, rect: DOMRect) {
    if (!reading?.image) return
    const index = probes.findIndex(p =>
      Math.hypot((p.point.x - point.x) * rect.width, (p.point.y - point.y) * rect.height) <= 13)
    if (index !== -1) {
      setNotice('')
      setProbes(probes.filter((_, i) => i !== index))
      return
    }
    const light = spotLight(reading.image, point)
    const warning = clipping(light)
    setNotice(warning)
    if (!warning) {
      const delta = previewStops(light) - reading.raw
      setProbes([...probes.slice(-7), { point, delta }])
    }
  }

  const zoneAt = (delta: number) => classifyZoneByEV(delta + state.selectedZone, 5)
  const delta = probes[probes.length - 1]?.delta
  const comparison = delta !== undefined
    ? t.zone + ' ' + ZONE_ROMAN[zoneAt(delta)] + ' (' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' EV)'
    : t.tapCompare
  const recovery = notice === 'under'
    ? (compare ? t.pickBrighter : zone ? t.retryDarkSpot : t.retryDarkFrame)
    : notice === 'clipped'
      ? (compare ? t.pickDarker : zone ? t.retryBrightSpot : t.retryBrightFrame)
      : null
  const status = notice ? t[notice] : compare ? comparison : busy ? t.reading :
    current ? (current.live ? t.live : t.held) + ' ' + describe(t, current) : t.liveWaiting
  function selectTab(next: MeterTab) {
    if (next === 'log' && review) {
      restore.current = review.id
      recall()
    }
    setTab(next)
    if (next !== activeTab) document.getElementById('tab-' + next)?.focus({ preventScroll: true })
  }

  function openSetup() {
    setSetupRequest(value => value + 1)
    selectTab('settings')
  }

  function editReference() {
    recall()
    if (editor) return selectTab(editor)
    if (reading) setEditor(activeTab === 'settings' ? 'settings' : 'meterTab')
    else void measure(zone ? (spot ?? { x: 0.5, y: 0.5 }) : undefined, true)
  }

  function applyReference(value: number | null, setup?: Conditions) {
    setExpired(false)
    if (reading) {
      // Confirming the displayed scene EV must not turn the camera's own
      // rounded estimate into an independent calibration.
      const unchanged = value !== null && current?.ev != null && value === Number(current.ev.toFixed(1))
      const calibration = value === null ? null : unchanged ? reference :
        { offset: value - reading.raw, settings: reading.settings }
      setReference(calibration)
      const next = readingFor(reading.raw, reading.estimate, calibration?.offset ?? null, false, reading.settings, reading.photo)
      onRead({ ...next, heldId: reading.id })
      if (!unchanged || setup) reading.revise(next.ev, next.source, setup)
    } else {
      setReference(null)
      onRead(null)
    }
    setEditor(undefined)
    if (value === null && activeTab === 'settings') openSetup()
    else returnToMeter()
  }

  function applyLens(value: number | undefined, setup?: Conditions) {
    remember(value)
    setReference(null)
    setExpired(false)
    if (reading) {
      const settings = withLens(reading.sensor, value)
      const estimate = estimateEV100(settings, reading.light, reading.average)
      const next = readingFor(reading.raw, estimate, null, false, settings, reading.photo)
      setReading({ ...reading, settings, estimate })
      onRead({ ...next, heldId: reading.id })
      if (estimate !== reading.estimate || current?.source !== next.source || setup) {
        reading.revise(next.ev, next.source, setup)
      }
    } else {
      clearMeasurement()
    }
    if (value !== undefined) returnToMeter()
  }

  function finishSetup() {
    setSettingsVersion(v => v + 1)
    setDirty(false)
    setCalibrating(false)
    returnToMeter()
  }

  function returnToMeter() {
    recall()
    setTab('meterTab')
    document.getElementById('tab-meterTab')?.focus({ preventScroll: true })
  }

  const referenceForm = (apply?: () => Conditions, changed = false) => reading && (
    <ReferenceForm initialEV={current?.ev ?? null} setup={!!apply} calibrated={offset !== null} onClose={() => {
      setEditor(undefined)
      if (activeTab !== 'settings' || (current?.ev != null && !dirty)) returnToMeter()
      else openSetup()
    }} onApply={value => applyReference(value, value !== null && changed ? apply?.() : undefined)} />
  )
  const latest = log.rows[0]?.capture
  const temporary = log.temporary && latest && latest.id === current?.heldId && latest.ev === current.ev
  const offerPhoto = !nativeCamera && current?.live && supportsPhoto()
  const canSetReference = reading && current && !current.needsAperture
  const landscape = t.landscape + ' 3:2'
  const portrait = t.portrait + ' 2:3'
  const area = shown?.capture.area
  const displayedZone = area ? 'zone' in area : zone
  const zoneValue = area && 'zone' in area ? area.zone : state.selectedZone
  const average = area && 'ec' in area ? area : undefined
  const vertical = average?.portrait ?? state.portrait
  const direction = vertical ? portrait : landscape
  const switchTo = t.switchPhoto(vertical ? landscape : portrait)
  const displayAspect = vertical ? 2 / 3 : 3 / 2
  const displayFrame = average ? filmFrame(getMainFocalMm(device), ratio, displayAspect, average.mm ?? mm) : liveFrame
  const target = zone ? (reviewing ? undefined : spot) ?? { x: 0.5, y: 0.5 } : undefined
  const savedEV = shown?.capture.ev ?? shown?.referenceEV
  function resume() {
    recall()
    clearMeasurement()
    if (error) {
      setCalibrating(true)
      openSetup()
    }
  }
  function pattern(enabled: boolean) {
    if (reviewing) resume()
    state.setZoneSysEnabled(enabled)
  }
  const directionButton = (
    <button className={styles.direction} title={switchTo}
      aria-label={t.photoOrientation + ', ' + direction + '. ' + switchTo}
      onClick={() => {
        if (reviewing) pattern(false)
        if (state.portrait === vertical) state.togglePhoto()
      }}>
      <span>
        <b className={styles.directionName}>{vertical ? t.portrait : t.landscape}</b>{' '}
        {vertical ? '2:3' : '3:2'}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 10a8 8 0 1 0-2 8M20 4v6h-6" />
        </svg>
      </span>
    </button>
  )
  const compareButton = (
    <button className={styles.compare} disabled={!reading?.image || reviewing || transient} aria-pressed={compare && !reviewing} onClick={() => {
      setNotice('')
      setCompare(!compare)
    }}><ControlIcon name="compare" size={22} />{t.compare}</button>
  )
  const zoneBar = (
    <ZoneBar selectedZone={zoneValue} onSelectZone={value => {
      if (reviewing) pattern(true)
      state.setSelectedZone(value)
    }} />
  )
  const browsing = activeTab !== 'meterTab'
  const tools = (
    <div className={styles.tools}>
      <div className={styles.pattern} role="group" aria-label={t.pattern}>
        <button aria-pressed={!displayedZone} onClick={() => pattern(false)}>{t.average}</button>
        <button aria-pressed={displayedZone} onClick={() => pattern(true)}>{t.zoneSpot}</button>
      </div>
      <Shutter disabled={busy || suspended || !ready || dirty || transient || (editor === 'meterTab' && !reviewing)}
        measure={() => void measure(target)} hold={() => void measure(target, false, true)} release={clearMeasurement}>
        {transient ? t.transient : busy ? t.reading : reviewing || reading || spot ? t.remeter : t.holdReading}
      </Shutter>
      <div className={styles.framing}>
        {displayedZone ? <span className={styles.tone}>{t.zoneTones[zoneValue - 3]}</span> : <FocalDial minimum={displayFrame.minimum} mm={displayFrame.mm} onChange={value => {
          if (reviewing) pattern(false)
          state.setFocalLength35mm(value)
        }} />}
        {displayedZone ? compareButton : directionButton}
      </div>
    </div>
  )
  const adjustments = (
    <>
      {tools}
      <MeterAdjustment review={shown} zoneBar={displayedZone ? zoneBar : undefined} />
    </>
  )
  const statusLabel = (
    <span role="status" className={styles.status} data-held={reviewing || (!!reading && !compare && !notice)}
      aria-live={reviewing || reading || notice ? 'polite' : 'off'}>
      {shown ? shown.label + (savedEV == null ? '' : ' ' + savedEV.toFixed(1) + ' EV₁₀₀') : transient && !notice ? t.transient + (current ? ' ' + describe(t, current) : '') : status}
    </span>
  )
  const headerStatus = !browsing && (reviewing || reading) ? (
    <button className={styles.resume} title={error ? t.settings : t.resume} onClick={resume} aria-label={error ? t.settings : t.resume}>
      {statusLabel}
      <ControlIcon name="resume" size={14} />
    </button>
  ) : statusLabel
  const comparing = !reviewing && compare && delta !== undefined && !notice
  const adjustable = current?.source === 'reference' && offset !== null && !!reading
  const inlineRecovery = !review && current?.ev == null && recovery
  const showHint = review
    ? review.legacy || review.referenceEV != null || error || review.capture.ev == null || adjustable
    : temporary || recovery || expired || (compare ? probes.length > 1 || state.gear.latitude : current?.source === 'reference')
  const pointValue = (diff: number) => current?.ev == null ? t.relative : (current.ev + diff).toFixed(1) + ' EV'
  const comparisonStats = comparing && (
    <div className={styles.stats} data-comparison role="status">
      <span>{t.basePoint} {ZONE_ROMAN[state.selectedZone]}<b>{pointValue(0)}</b></span>
      <span>{t.difference}<b>{delta > 0 ? '+' : ''}{delta.toFixed(1)} EV</b></span>
      <span>{t.probePoint} {ZONE_ROMAN[zoneAt(delta)]}<b>{pointValue(delta)}</b></span>
    </div>
  )
  const failure = error && (
    <div className={panel.setup}>
      <h2>{t.cameraOff}</h2>
      <p role="alert">{t[error]}</p>
      {supported && <button className={panel.primary} onClick={() => {
        recall()
        setError('')
      }}>{t.retry}</button>}
    </div>
  )
  return (
    <>
      <section data-camera className={app.leftPanel} data-browse={browsing || undefined} data-history={reviewing || undefined}>
        <MeterControls filtering={activeTab === 'log'} review={shown} zone={displayedZone ? zoneValue : undefined} source={source}
          status={!browsing && ((ready && !suspended) || reviewing) ? headerStatus : undefined} />
        <div
          className={styles.preview} data-review={reviewing}
          onClick={(e) => {
            if (browsing || e.target !== e.currentTarget || busy || (editor && !reviewing)) return
            if (dirty) return
            const frame = reviewing ? video.current : frozen.current ?? video.current
            if (!frame || !ready) return
            const rect = frame.getBoundingClientRect()
            if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return
            if (!zone) {
              void measure()
              return
            }
            const point = {
              x: (e.clientX - rect.left) / rect.width,
              y: (e.clientY - rect.top) / rect.height,
            }
            if (compare && !reviewing) comparePoint(point, rect)
            else void measure(point)
          }}
        >
          {nativeCamera
            ? <canvas ref={attach} style={frameSize(ratio)} className={styles.video} />
            : <video ref={attach} onResize={resize} onLoadedMetadata={resize} style={frameSize(ratio)} className={styles.video} playsInline muted autoPlay />}
          {suspended && !reviewing ? (
            <div className={styles.errorOverlay} role="status">
              {retryResume ? <button className={panel.primary} onClick={() => {
                setRetryResume(false)
                void connection.current?.retry()
              }}>{t.retry}</button> : t.waiting}
            </div>
          ) : ready || reviewing ? (
            <>
              {!displayedZone && (
                <div
                  className={styles.guideBox}
                  style={frameSize(ratio, displayFrame.zoom, displayAspect)}
                />
              )}
              {!reviewing && compare && reading?.image ? (
                <div className={styles.frozen}>
                  <div className={styles.image} style={frameSize(reading.image.width / reading.image.height)}>
                    <canvas ref={frozen} />
                    {spot && <SpotMeter label {...spot} zone={state.selectedZone} />}
                    {probes.map(p => (
                      <SpotMeter probe label key={p.point.x + ',' + p.point.y} {...p.point} zone={zoneAt(p.delta)} />
                    ))}
                  </div>
                </div>
              ) : !reviewing && target && (
                <div className={styles.overlay} style={frameSize(ratio)}>
                  <SpotMeter label {...target} zone={reading ? state.selectedZone : undefined} />
                </div>
              )}
            </>
          ) : (
            <div className={styles.errorOverlay} role="status">
              {error ? t.cameraOff : t.access}
            </div>
          )}
        </div>
        {browsing ? <BrowseSummary settings={activeTab === 'settings'} count={history.rows.length} latest={history.rows[0]?.id} /> :
          ready || reviewing ? adjustments : <div className={styles.reserved} />}
      </section>
      <MeterTabs latestId={history.rows[0]?.id}
        cancelSettings={editor ? undefined : finishSetup} keepMeter={editor === 'meterTab' || !!review}
        setupRequest={setupRequest} error={error} tab={activeTab}
        select={selectTab}
        log={entries}
        settings={<>
          {activeTab === 'settings' && calibrating && failure}
          <MeterSettings key={settingsVersion} clearSelection={clearSelection} close={finishSetup} inline={{
            onDirty: setDirty,
            editing: editor === 'settings',
            ready: current?.ev != null,
            finish: finishSetup,
            render: (apply, changed) => (
              <Group title={t.calibrate} detail="" expanded={calibrating} onOpenChange={setCalibrating}>
                {!error && <CameraSetup key={JSON.stringify([offset === null, lens.key, lens.aperture])}
                  current={current} aperture={lens.aperture} automatic={lens.automatic} reported={lens.reported} busy={busy || suspended || !ready}
                  recovery={recovery} expired={expired} offset={offset}
                  applyLens={value => applyLens(value, value !== undefined && changed ? apply() : undefined)}
                  freeze={editReference} relative={() => { apply(); returnToMeter() }} reset={() => applyReference(null)}
                  reference={editor === 'settings' && referenceForm(apply, changed)} />}
              </Group>
            ),
          }} />
        </>}
        meterTab={dirty && !review ? (
          <div className={panel.setup}>
            <p>{t.pendingSetup}</p>
            <button className={panel.primary} onClick={openSetup}>{t.settings}</button>
          </div>
        ) : editor === 'meterTab' && !review ? (
          <div className={panel.setup}>{referenceForm()}</div>
        ) : ready || review ? <>
          {review ? <RecalledPairs review={review} /> : current?.ev != null ? children : (
            <div className={panel.setup}>
              <h2>{current ? t.relative : t.noReading}</h2>
              {inlineRecovery && <small className={panel.hint} aria-live="polite">{inlineRecovery}</small>}
              {!recovery && !expired && <p>{offerPhoto ? t.photoHint : current?.needsAperture ? t.confirmPhone :
                !current ? t.liveWaiting : canSetReference ? t.needReference : t.incomplete}</p>}
              {canSetReference && <button className={panel.link} onClick={editReference}>{t.reference}</button>}
            </div>
          )}
          {comparisonStats}
          {!inlineRecovery && <small hidden={!showHint} data-adjustable={adjustable}
            className={panel.hint} aria-live={recovery || temporary ? 'polite' : 'off'}>
            {review ? <>
              {review.legacy && t.legacyGear}
              {review.referenceEV != null ? <button className={panel.link} onClick={() => review.setReference()}>
                {t.release} EV {review.referenceEV}
              </button> : !review.legacy && (error ? t.cameraOff : review.capture.ev == null ? t.relative : t.recallHint)}
            </> : <>
              {temporary && !compare && !recovery && <strong>{t.sessionLog} </strong>}
              {recovery ?? (compare ? describeSpan(t, probes, state.gear.latitude) :
                expired ? t.expired : adjustable ?
                  <button className={panel.link} onClick={editReference}>{t.adjustReference}</button> :
                current?.source === 'reference' ? t.referenceEstimate :
                reading ? (zone ? t.chooseZone : t.again) : zone ? t.tapSpot : t.tapFrame)}
            </>}
          </small>}
        </> : failure || <div className={panel.setup}><p>{t.liveWaiting}</p></div>}
      />
    </>
  )
}
