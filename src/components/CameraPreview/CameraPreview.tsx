import type { Messages } from '../../i18n/en'
import { useLocale } from '../../i18n/context'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { startCamera, sampleFrame, spotLight, exposureSettings, type CameraReading, type ReadingSource } from '../../lib/camera'
import { changedExposure } from '../../lib/camera-exposure'
import { ZONE_ROMAN } from '../../types'
import { clipping, formatRelativeLight, previewStops, classifyZoneByEV } from '../../lib/exposure-engine'
import { sampleRect, type Point } from '../../lib/geometry'
import { SpotMeter } from '../ZoneSystem/SpotMeter'
import { ZoneBar } from '../ZoneSystem/ZoneBar'
import { FocalDial } from '../Dials/FocalDial'
import { useAppState } from '../../state/context'
import { getMainFocalMm } from '../../lib/devices'
import { ReferenceModal } from './ReferenceModal'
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
  raw: number
  settings: ReturnType<typeof exposureSettings>
  image?: HTMLCanvasElement
  estimate: number | null
  revise: (value: number | null, source: ReadingSource) => void
}
type Probe = { point: Point; delta: number }
type Props = {
  current: CameraReading | null
  phoneAperture?: number | null
  onSessionEnd?: () => void
  onRead: (reading: CameraReading | null) => void
  record: (id: number, stops: number, absolute: number | null, source: ReadingSource) => Reading['revise']
}

function readingFor(stops: number, estimate: number | null, offset: number | null, live: boolean,
  settings: Reading['settings']): CameraReading {
  const needsAperture = !!settings.seconds && !!settings.iso && settings.aperture === null
  if (offset !== null) return { stops, ev: stops + offset, source: 'reference', live, needsAperture }
  return { stops, ev: estimate, source: estimate === null ? 'relative' : 'camera', live, needsAperture }
}

type CameraError = 'privacy' | 'disconnected' | 'paused' | 'unsupported' | 'insecure' |
  'denied' | 'missing' | 'unavailable' | 'frameError'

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

export function CameraPreview({ current, onRead, record, phoneAperture, onSessionEnd }: Props) {
  const { t } = useLocale()
  const state = useAppState()
  const { zoneSysEnabled: zone, focalLength35mm: mm, device } = state
  const zoom = Math.max(1, mm / getMainFocalMm(device))
  const video = useRef<HTMLVideoElement>(null)
  const pending = useRef<symbol>()
  const supported = typeof navigator.mediaDevices?.getUserMedia === 'function'
  const [orientation] = useState(() => window.matchMedia('(orientation: landscape)'))
  const [aspect, setAspect] = useState(orientation.matches ? 3 / 2 : 2 / 3)
  useEffect(() => {
    const rotate = () => setAspect(orientation.matches ? 3 / 2 : 2 / 3)
    orientation.addEventListener('change', rotate)
    return () => orientation.removeEventListener('change', rotate)
  }, [orientation])
  const [ratio, setRatio] = useState(4 / 3)
  function resize() {
    const stream = video.current
    if (stream?.videoWidth && stream.videoHeight) setRatio(stream.videoWidth / stream.videoHeight)
  }
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<CameraError | ''>('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<ReturnType<typeof clipping> | 'waiting'>('')
  const [spot, setSpot] = useState<Point>()
  const [reading, setReading] = useState<Reading | null>(null)
  const [reference, setReference] = useState<{ offset: number; settings: Reading['settings'] } | null>(null)
  const offset = reference?.offset ?? null
  const [expired, setExpired] = useState(false)
  const [referenceOpen, setReferenceOpen] = useState(false)

  const [compare, setCompare] = useState(false)
  const [probes, setProbes] = useState<Probe[]>([])
  const frozen = useRef<HTMLCanvasElement>(null)

  const clearMeasurement = useCallback(() => {
    pending.current = undefined
    setCompare(false)
    setProbes([])
    setBusy(false)
    setReferenceOpen(false)
    setSpot(undefined)
    setReading(null)
    setNotice('')
    onRead(null)
  }, [onRead])

  const endSession = useCallback((message: CameraError) => {
    clearMeasurement()
    setReady(false)
    onSessionEnd?.()
    setError(message)
    setReference(null)
    setExpired(false)
  }, [clearMeasurement, onSessionEnd])

  useEffect(() => {
    if (error) return
    const controller = new AbortController()
    const { signal } = controller
    const fail = (message: CameraError) => {
      if (signal.aborted) return
      controller.abort()
      endSession(message)
    }
    const pause = () => {
      if (document.hidden) fail('privacy')
    }
    const player = video.current!
    async function connect() {
      // Skip a mount that was immediately cleaned up (including React StrictMode).
      await Promise.resolve()
      if (signal.aborted) return
      if (document.hidden) return pause()
      try {
        await startCamera(player, signal, () => fail('disconnected'))
        if (signal.aborted) return
        player.addEventListener('pause', () => fail('paused'), { signal })
        setReady(true)
      } catch (err) {
        if (!supported) {
          fail(window.isSecureContext
            ? 'unsupported'
            : 'insecure')
        } else if (err instanceof DOMException && err.name === 'NotAllowedError') {
          fail('denied')
        } else if (err instanceof DOMException && err.name === 'NotFoundError') {
          fail('missing')
        } else {
          fail('unavailable')
        }
      }
    }
    document.addEventListener('visibilitychange', pause, { signal })
    void connect()
    return () => {
      controller.abort()
      pending.current = undefined
    }
  }, [error, endSession, supported])

  // Frame size only affects the average, never the spot sample.
  const frame = zone ? null : mm
  useLayoutEffect(clearMeasurement, [frame, phoneAperture, clearMeasurement])

  useEffect(() => {
    if (!ready || reading || busy) return
    let stopped = false
    async function sample() {
      try {
        const settings = exposureSettings(video.current!, phoneAperture)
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
  }, [ready, reading, busy, notice, zoom, aspect, zone, spot, offset, reference, phoneAperture, onRead])

  useLayoutEffect(() => {
    if (!compare || !reading?.image || !frozen.current) return
    const canvas = frozen.current
    canvas.width = reading.image.width
    canvas.height = reading.image.height
    canvas.getContext('2d')?.drawImage(reading.image, 0, 0)
  }, [compare, reading])

  async function measure(target?: Point) {
    if (!ready || !video.current) return
    const id = Symbol()
    pending.current = id
    setCompare(false)
    setProbes([])
    setSpot(target)
    setBusy(true)
    setNotice('')
    setReading(null)
    onRead(null)
    try {
      const settings = exposureSettings(video.current, phoneAperture)
      const stale = reference && changedExposure(reference.settings, settings)
      if (stale) {
        setReference(null)
        setExpired(true)
      }
      const { image, light, estimate } = await sampleFrame(video.current, zoom, target, false, settings, aspect)
      if (pending.current !== id) return
      const warning = clipping(light)
      if (warning) {
        setNotice(warning)
        return
      }
      const raw = previewStops(light)
      const timestamp = Date.now()
      const next = readingFor(raw, estimate, stale ? null : offset, false, settings)
      const revise = record(timestamp, raw, next.ev, next.source)
      setReading({ raw, image, settings, estimate, revise })
      onRead(next)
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
  return (
    <>
      <div
        className={styles.preview}
        onClick={(e) => {
          if (e.target !== e.currentTarget || busy) return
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
        <video ref={video} onResize={resize} onLoadedMetadata={resize} style={frameSize(ratio)} className={styles.video} playsInline muted autoPlay />
        {ready ? (
          <>
            {!zone && (
              <div
                className={styles.guideBox}
                style={frameSize(ratio, zoom, aspect)}
              />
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
            {error ? t[error] : t.access}
            {error && supported && (
              <button onClick={() => setError('')}>{t.retry}</button>
            )}
          </div>
        )}
      </div>
      {ready && (
        <>
          {zone ? (
            <ZoneBar
              selectedZone={state.selectedZone}
              onSelectZone={state.setSelectedZone}
            />
          ) : (
            <FocalDial />
          )}
          <div className={styles.controls} data-reference={!!reading && current?.source === 'relative'}>
            <button
              disabled={busy}
              onClick={() => void measure(zone ? (spot ?? { x: 0.5, y: 0.5 }) : undefined)}
            >
              {busy ? t.reading : zone ? (spot ? t.remeasure : t.center) : t.measure}
            </button>
            <button disabled={!reading} onClick={() => setReferenceOpen(true)}>
              {offset === null
                ? t.reference
                : t.offset + ' ' + (offset >= 0 ? '+' : '') + offset.toFixed(1) + ' EV'}
            </button>
          </div>
          <small aria-live={recovery ? 'polite' : 'off'}>
            {recovery ?? (compare ? describeSpan(t, probes, state.gear.latitude) :
              current?.source === 'reference' ? t.referenceEstimate :
              current?.source === 'camera' ? t.cameraEstimate :
              expired ? t.expired :
              current?.needsAperture ? t.confirmPhone :
              reading ? (zone ? t.chooseZone : t.again) :
              zone ? t.tapSpot : t.tapFrame(zoom.toFixed(1)))}
          </small>
          {referenceOpen && reading && (
            <ReferenceModal
              calibrated={offset !== null}
              onClose={() => setReferenceOpen(false)}
              onApply={(value) => {
                setExpired(false)
                const calibration = value === null ? null : { offset: value - reading.raw, settings: reading.settings }
                setReference(calibration)
                const next = readingFor(reading.raw, reading.estimate, calibration?.offset ?? null, false, reading.settings)
                onRead(next)
                reading.revise(next.ev, next.source)
                setReferenceOpen(false)
              }}
            />
          )}
        </>
      )}
    </>
  )
}
