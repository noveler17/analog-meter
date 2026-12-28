import type { Conditions } from '../../state/appState'
import { readingSummary } from '../../i18n/log'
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
import { CameraSetup } from './CameraSetup'
import { ECDial } from '../Dials/ECDial'
import { FilmButton } from '../FilmSpeed'
import { SavedExposure } from '../SavedExposure'
import { savedCapture } from '../../lib/saved-exposure'
import { MeterLog } from '../MeterLog'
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
  current: CameraReading | null
  source: ReactNode
  children: ReactNode
  log: ReturnType<typeof useMeterLog>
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
  return ev === null ? formatRelativeLight(stops, t.relativeUnit) : '≈ ' + ev.toFixed(1) + ' EV₁₀₀'
}

function describeSpan(t: Messages, probes: Probe[], latitude: number) {
  if (!probes.length) return t.anotherSpot
  const stops = [0, ...probes.map(probe => probe.delta)]
  const span = Math.round((Math.max(...stops) - Math.min(...stops)) * 10) / 10
  const summary = t.span(stops.length, span.toFixed(1))
  if (!latitude) return summary
  return summary + ', ' + (span > latitude ? t.over((span - latitude).toFixed(1)) : t.within)
}

export function CameraPreview({ current, onRead, record, source, children, log, clearSelection }: Props) {
  const { t, language } = useLocale()
  const state = useAppState()
  const { zoneSysEnabled: zone, focalLength35mm: requestedMm, device } = state
  const video = useRef<Preview | null>(null)
  const attach = useCallback((node: Preview | null) => { video.current = node }, [])
  const pending = useRef<symbol>()
  const supported = nativeCamera || typeof navigator.mediaDevices?.getUserMedia === 'function'
  const aspect = state.portrait ? 2 / 3 : 3 / 2
  const { lens, observe, remember, reset: resetLens } = usePhoneLens()
  const [tab, setTab] = useState<MeterTab>()
  const [setupRequest, setSetupRequest] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [ratio, setRatio] = useState(4 / 3)
  const { minimum, mm, zoom } = filmFrame(getMainFocalMm(device), ratio, aspect, requestedMm)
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
  const activeTab = tab ?? 'settings'
  const logReturn = useRef<number | undefined>(undefined)
  const [savedId, setSavedId] = useState<number>()
  const saved = log.rows.find(row => row.id === savedId)
  const snapshot = saved && savedCapture(saved, state.gear)
  const summary = saved && readingSummary(t, saved)
  const reviewing = activeTab === 'meterTab' && !!snapshot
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
    setSavedId(undefined)
    setTab('settings')
    setError(message)
    setReference(null)
  }, [clearMeasurement, resetLens])

  useEffect(() => {
    if (error) return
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
      pending.current = undefined
    }
  }, [error, endSession, supported])

  useLayoutEffect(() => {
    if (suspended && !reading) onRead(null)
  }, [suspended, reading, onRead])

  // Frame size only affects the average, never the spot sample.
  const frame = zone ? null : mm
  const sourceRatio = zone ? null : ratio
  useLayoutEffect(clearMeasurement, [frame, sourceRatio, aspect, clearMeasurement])

  useEffect(() => {
    if (!ready || suspended || reading || busy) return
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
        // Route only the first usable frame. A later metadata change must not steal focus.
        if (next) setTab(previous => previous ?? 'meterTab')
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
  }, [ready, suspended, reading, busy, notice, zoom, aspect, zone, spot, offset, reference, observe, lens.aperture, onRead])

  useLayoutEffect(() => {
    if (!compare || !reading?.image || !frozen.current) return
    const canvas = frozen.current
    canvas.width = reading.image.width
    canvas.height = reading.image.height
    canvas.getContext('2d')?.drawImage(reading.image, 0, 0)
  }, [compare, reading, reviewing, suspended])

  async function measure(target?: Point, forReference = false) {
    if (!ready || suspended || !video.current) return
    // A manual hold can be the first usable sample after clipping.
    setSavedId(undefined)
    if (!forReference) setTab('meterTab')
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
      const usePhoto = preview instanceof HTMLVideoElement && !forReference && (!reference || stale)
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
      const revise = record(timestamp, raw, next.ev, next.source, mm)
      setReading({ id: timestamp, raw, image, photo: !!shot, sensor: shot?.settings ?? sensor, light, average, settings: measured, estimate, revise })
      if (forReference) setEditor('settings')
      onRead({ ...next, heldId: timestamp })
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
    setTab(next)
    if (next !== activeTab) document.getElementById('tab-' + next)?.focus({ preventScroll: true })
  }

  function openSetup() {
    setSetupRequest(value => value + 1)
    selectTab('settings')
  }

  function editReference() {
    setSavedId(undefined)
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
    if (ready) returnToMeter()
    else openSetup()
  }

  function returnToMeter() {
    setSavedId(undefined)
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
  const logged = latest && latest.id === current?.heldId && latest.ev === current.ev
  const offerPhoto = !nativeCamera && current?.live && supportsPhoto()
  const canSetReference = reading && current && !current.needsAperture
  const pendingFrame = !tab && !notice
  const showShutter = ready && !suspended && !pendingFrame && !reviewing && !editor && !dirty &&
    (activeTab === 'meterTab' || activeTab === 'log')
  const landscape = t.landscape + ' 3:2'
  const portrait = t.portrait + ' 2:3'
  const direction = state.portrait ? portrait : landscape
  const switchTo = t.switchPhoto(state.portrait ? landscape : portrait)
  return (
    <>
      <section className={app.leftPanel}>
        <div className={styles.shooting}>
          {source}
          {showShutter && (
            <button className={panel.primary} disabled={busy}
              onClick={() => void measure(zone ? (spot ?? { x: 0.5, y: 0.5 }) : undefined, false)}>
              {busy ? t.reading : zone ? (spot ? t.remeasure : t.center) : reading ? t.remeter : t.holdReading}
            </button>
          )}
        </div>
        <div
          className={styles.preview}
          onClick={(e) => {
            if (e.target !== e.currentTarget || reviewing || pendingFrame || busy || editor || activeTab === 'log') return
            if (dirty) return
            const frame = frozen.current ?? video.current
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
            if (compare) comparePoint(point, rect)
            else void measure(point)
          }}
        >
          {nativeCamera
            ? <canvas ref={attach} style={frameSize(ratio)} className={styles.video} />
            : <video ref={attach} onResize={resize} onLoadedMetadata={resize} style={frameSize(ratio)} className={styles.video} playsInline muted autoPlay />}
          {reviewing ? (
            <div className={styles.archive}>
              <strong>{t.savedReading}</strong>
              {saved && summary && <>
                <time>{new Date(saved.id).toLocaleString(language)}</time>
                <b>{summary.value}</b>
                <span>{summary.detail}</span>
              </>}
            </div>
          ) : suspended ? (
            <div className={styles.errorOverlay} role="status">
              {retryResume ? <button className={panel.primary} onClick={() => {
                setRetryResume(false)
                void connection.current?.retry()
              }}>{t.retry}</button> : t.waiting}
            </div>
          ) : ready ? (
            <>
              {!zone && (
                <div
                  className={styles.guideBox}
                  style={frameSize(ratio, zoom, aspect)}
                />
              )}
              {!zone && (
                <button className={styles.direction} title={switchTo}
                  aria-label={t.photoOrientation + ', ' + direction + '. ' + switchTo}
                  onClick={state.togglePhoto}>
                  <span>
                    <i data-portrait={state.portrait} />{direction}
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 10a8 8 0 1 0-2 8M20 4v6h-6" />
                    </svg>
                  </span>
                </button>
              )}
              {compare && reading?.image ? (
                <div className={styles.frozen}>
                  <div className={styles.image} style={frameSize(reading.image.width / reading.image.height)}>
                    <canvas ref={frozen} />
                    {spot && <SpotMeter {...spot} zone={state.selectedZone} />}
                    {probes.map(p => (
                      <SpotMeter key={p.point.x + ',' + p.point.y} {...p.point} zone={zoneAt(p.delta)} />
                    ))}
                  </div>
                </div>
              ) : spot && (
                <div className={styles.overlay} style={frameSize(ratio)}>
                  <SpotMeter {...spot} zone={state.selectedZone} />
                </div>
              )}
              {reading && zone && (
                <button className={styles.compare} aria-pressed={compare} onClick={() => {
                  setNotice('')
                  setCompare(!compare)
                }}>{t.compare}</button>
              )}
              {reading && (
                <button className={styles.resume} onClick={clearMeasurement}>{t.resume}</button>
              )}
              <output className={styles.status} data-held={!!reading && !compare && !notice}
                aria-live={reading || notice ? 'polite' : 'off'}>{status}</output>
            </>
          ) : (
            <div className={styles.errorOverlay} role="status">
              {error ? t.cameraOff : t.access}
            </div>
          )}
        </div>
        {ready && !reviewing && <div className={styles.tools}>
          <div className={styles.pattern} role="group" aria-label={t.pattern}>
            <button aria-pressed={!zone} onClick={() => state.setZoneSysEnabled(false)}>{t.average}</button>
            <button aria-pressed={zone} onClick={() => state.setZoneSysEnabled(true)}>{t.zoneSpot}</button>
          </div>
          {zone ? <ZoneBar selectedZone={state.selectedZone} onSelectZone={state.setSelectedZone} /> : <FocalDial minimum={minimum} mm={mm} />}
        </div>}
      </section>
      <MeterTabs latestId={latest?.id}
        cancelSettings={editor ? undefined : finishSetup} keepMeter={editor === 'meterTab' || !!snapshot}
        pending={pendingFrame} setupRequest={setupRequest} error={error} tab={activeTab}
        select={next => next === 'settings' && !dirty && !editor ? openSetup() : selectTab(next)}
        log={<MeterLog log={log} restore={logReturn} open={id => {
          setSavedId(id)
          selectTab('meterTab')
        }} />}
        settings={<>
          {error ? <div className={panel.setup}>
            <h2>{t.cameraOff}</h2>
            <p role="alert">{t[error]}</p>
            {supported && <button className={panel.primary} onClick={() => {
              setSavedId(undefined)
              setTab(undefined)
              setError('')
            }}>{t.retry}</button>}
          </div> : null}
          <MeterSettings key={settingsVersion} clearSelection={clearSelection} close={finishSetup} inline={{
            onDirty: setDirty,
            editing: editor === 'settings',
            ready: current?.ev != null,
            finish: finishSetup,
            render: (apply, changed) => ready && (
              <CameraSetup key={JSON.stringify([offset === null, lens.key, lens.aperture])}
                current={current} aperture={lens.aperture} automatic={lens.automatic} reported={lens.reported} zone={zone} busy={busy || suspended}
                recovery={recovery} expired={expired} offset={offset}
                applyLens={value => applyLens(value, value !== undefined && changed ? apply() : undefined)}
                freeze={editReference} relative={() => { apply(); returnToMeter() }} reset={() => applyReference(null)}
                reference={editor === 'settings' && referenceForm(apply, changed)} />
            ),
          }} />
        </>}
        meterTab={saved && snapshot ? (
          <SavedExposure key={saved.id} entry={saved} capture={snapshot} choose={log.choose}
            back={() => { logReturn.current = saved.id; setSavedId(undefined); selectTab('log') }} resume={returnToMeter} held={!!reading} />
        ) : dirty ? (
          <div className={panel.setup}>
            <p>{t.pendingSetup}</p>
            <button className={panel.primary} onClick={openSetup}>{t.settings}</button>
          </div>
        ) : editor === 'meterTab' ? (
          <div className={panel.setup}>{referenceForm()}</div>
        ) : ready ? <>
          {current?.ev != null ? children : (
            <div className={panel.setup}>
              <h2>{current ? t.relative : t.noReading}</h2>
              {!recovery && !expired && <p>{offerPhoto ? t.photoHint : current?.needsAperture ? t.confirmPhone :
                !current ? t.liveWaiting : canSetReference ? t.needReference : t.incomplete}</p>}
              {canSetReference && <button className={panel.link} onClick={editReference}>{t.reference}</button>}
            </div>
          )}
          <small className={panel.hint} aria-live={recovery || logged ? 'polite' : 'off'}>
            {logged && !compare && !recovery && <strong>{log.temporary ? t.sessionLog : t.logged} </strong>}
            {recovery ?? (compare ? describeSpan(t, probes, state.gear.latitude) :
              expired ? t.expired : current?.source === 'reference' && offset !== null && reading ?
                <button className={panel.link} onClick={editReference}>{t.adjustReference}</button> :
              current?.source === 'reference' ? t.referenceEstimate :
              reading ? (zone ? t.chooseZone : t.again) : zone ? t.tapSpot : t.tapFrame)}
          </small>
          <footer className={panel.actions}>
            {zone ? <small>{t.zone} {ZONE_ROMAN[state.selectedZone]} ({state.selectedZone - 5} EV)<br/>{t.pausedEC}</small> :
              <ECDial value={state.ec} onChange={state.setEC} />}
            <FilmButton />
          </footer>
        </> : <div className={panel.setup}>
          <p>{t.manualAlternative}</p>
          {error && <button className={panel.link} onClick={openSetup}>{t.settings}</button>}
        </div>}
      />
    </>
  )
}
