import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { startCamera, sampleFrame, spotLight, exposureSettings, type CameraReading, type ReadingSource } from '../../lib/camera'
import { changedExposure } from '../../lib/camera-exposure'
import { ZONE_ROMAN } from '../../types'
import { clipping, formatRelativeLight, previewStops, classifyZoneByEV } from '../../lib/exposure-engine'
import type { Point } from '../../lib/geometry'
import { SpotMeter } from '../ZoneSystem/SpotMeter'
import { ZoneBar } from '../ZoneSystem/ZoneBar'
import { FocalDial } from '../Dials/FocalDial'
import { useAppState } from '../../state/context'
import { getMainFocalMm } from '../../lib/devices'
import { ReferenceModal } from './ReferenceModal'
import styles from './CameraPreview.module.css'

type Reading = {
  raw: number
  settings: ReturnType<typeof exposureSettings>
  image?: HTMLCanvasElement
  estimate: number | null
  revise: (value: number | null, source: ReadingSource) => void
}
type Probe = { point: Point; delta: number }
type Props = {
  phoneAperture?: number | null
  onSessionEnd?: () => void
  onReady?: () => void
  onRead: (reading: CameraReading | null) => void
  record: (id: number, stops: number, absolute: number | null, source: ReadingSource) => Reading['revise']
}

function readingFor(stops: number, estimate: number | null, offset: number | null, live: boolean): CameraReading {
  if (offset !== null) return { stops, ev: stops + offset, source: 'reference', live }
  return { stops, ev: estimate, source: estimate === null ? 'relative' : 'camera', live }
}

function describe({ stops, ev }: CameraReading) {
  return ev === null ? formatRelativeLight(stops) : '≈ ' + ev.toFixed(1) + ' EV₁₀₀'
}

function describeSpan(probes: Probe[], latitude: number) {
  if (!probes.length) return 'Tap another spot in the frozen frame'
  const stops = [0, ...probes.map(probe => probe.delta)]
  const span = Math.round((Math.max(...stops) - Math.min(...stops)) * 10) / 10
  const summary = stops.length + ' spots, span ' + span.toFixed(1) + ' EV'
  if (!latitude) return summary
  return summary + (span > latitude ? ', over by ' + (span - latitude).toFixed(1) + ' EV' : ', within film range')
}

export function CameraPreview({ onRead, record, phoneAperture, onSessionEnd, onReady }: Props) {
  const state = useAppState()
  const { zoneSysEnabled: zone, focalLength35mm: mm, device } = state
  const zoom = Math.max(1, mm / getMainFocalMm(device))
  const video = useRef<HTMLVideoElement>(null)
  const pending = useRef<symbol>()
  const supported = typeof navigator.mediaDevices?.getUserMedia === 'function'
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [spot, setSpot] = useState<Point>()
  const [reading, setReading] = useState<Reading | null>(null)
  const [reference, setReference] = useState<{ offset: number; settings: Reading['settings'] } | null>(null)
  const offset = reference?.offset ?? null
  const [expired, setExpired] = useState(false)
  const [referenceOpen, setReferenceOpen] = useState(false)

  const [live, setLive] = useState<CameraReading | null>(null)
  const [needsAperture, setNeedsAperture] = useState(false)
  const [compare, setCompare] = useState(false)
  const [probes, setProbes] = useState<Probe[]>([])
  const frozen = useRef<HTMLCanvasElement>(null)

  const clearMeasurement = useCallback(() => {
    pending.current = undefined
    setLive(null)
    setNeedsAperture(false)
    setCompare(false)
    setProbes([])
    setBusy(false)
    setReferenceOpen(false)
    setSpot(undefined)
    setReading(null)
    setNotice('')
    onRead(null)
  }, [onRead])

  const endSession = useCallback((message: string) => {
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
    const fail = (message: string) => {
      if (signal.aborted) return
      controller.abort()
      endSession(message)
    }
    const pause = () => {
      if (document.hidden) fail('Camera paused for privacy. Reference cleared.')
    }
    const player = video.current!
    async function connect() {
      // Skip a mount that was immediately cleaned up (including React StrictMode).
      await Promise.resolve()
      if (signal.aborted) return
      if (document.hidden) return pause()
      try {
        await startCamera(player, signal, () => fail('Camera disconnected. Reference cleared.'))
        if (signal.aborted) return
        player.addEventListener('pause', () => fail('Video paused. Reference cleared.'), { signal })
        setReady(true)
        onReady?.()
      } catch (err) {
        if (!supported) {
          fail(window.isSecureContext
            ? 'Camera access is unavailable in this browser. Use Manual EV.'
            : 'Camera requires HTTPS or localhost. Use Manual EV.')
        } else if (err instanceof DOMException && err.name === 'NotAllowedError') {
          fail('Allow camera access in site settings, then retry.')
        } else if (err instanceof DOMException && err.name === 'NotFoundError') {
          fail('No camera found. Connect one or use Manual EV.')
        } else {
          fail('Camera unavailable. Close other camera apps and retry.')
        }
      }
    }
    document.addEventListener('visibilitychange', pause, { signal })
    void connect()
    return () => {
      controller.abort()
      pending.current = undefined
    }
  }, [error, endSession, supported, onReady])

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
          setLive(null)
          onRead(null)
          return
        }
        const target = zone ? (spot ?? { x: 0.5, y: 0.5 }) : undefined
        const { light, estimate } = await sampleFrame(video.current!, zoom, target, true, settings)
        if (stopped || pending.current) return
        const warning = clipping(light)
        setNotice(warning)
        const next = warning ? null : readingFor(previewStops(light), estimate, offset, true)
        setLive(next)
        setNeedsAperture(!!settings.seconds && !!settings.iso && settings.aperture === null)
        onRead(next)
      } catch {
        if (stopped || pending.current) return
        setNotice('Waiting for frame…')
        setLive(null)
        onRead(null)
      }
    }
    if (!notice) void sample()
    const timer = window.setInterval(sample, 350)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [ready, reading, busy, notice, zoom, zone, spot, offset, reference, phoneAperture, onRead])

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
    setLive(null)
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
      const { image, light, estimate } = await sampleFrame(video.current, zoom, target, false, settings)
      if (pending.current !== id) return
      if (clipping(light)) {
        setNotice(clipping(light))
        return
      }
      const raw = previewStops(light)
      const timestamp = Date.now()
      const next = readingFor(raw, estimate, stale ? null : offset, false)
      const revise = record(timestamp, raw, next.ev, next.source)
      setNeedsAperture(!!settings.seconds && !!settings.iso && settings.aperture === null)
      setReading({ raw, image, settings, estimate, revise })
      onRead(next)
    } catch {
      if (pending.current === id) {
        endSession('Frame unavailable. Retry and check your reference.')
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
    ? 'Zone ' + ZONE_ROMAN[zoneAt(delta)] + ' (' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' EV)'
    : 'Tap to compare'
  const current = reading ? readingFor(reading.raw, reading.estimate, offset, false) : live
  const status = notice || (compare ? comparison : busy ? 'Reading…' :
    current ? (current.live ? 'Live ' : 'Held ') + describe(current) : 'Live Waiting…')
  return (
    <>
      <div
        className={styles.preview}
        onClick={(e) => {
          if (e.target !== e.currentTarget || busy) return
          if (!zone) {
            void measure()
            return
          }
          const rect = (frozen.current ?? e.currentTarget).getBoundingClientRect()
          if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return
          const point = {
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          }
          if (compare) comparePoint(point, rect)
          else void measure(point)
        }}
      >
        <video ref={video} className={styles.video} playsInline muted autoPlay />
        {ready ? (
          <>
            {!zone && (
              <div
                className={styles.guideBox}
                style={{
                  width: 100 / zoom + '%',
                  height: 100 / zoom + '%',
                }}
              />
            )}
            {compare && reading?.image ? (
              <div className={styles.frozen}>
                <div className={styles.image} style={{
                  aspectRatio: reading.image.width / reading.image.height,
                  width: 'min(100%, ' + (100 * reading.image.width / reading.image.height) + 'cqh)',
                }}>
                  <canvas ref={frozen} />
                  {spot && <SpotMeter {...spot} zone={state.selectedZone} />}
                  {probes.map(p => (
                    <SpotMeter key={p.point.x + ',' + p.point.y} {...p.point} zone={zoneAt(p.delta)} />
                  ))}
                </div>
              </div>
            ) : spot && <SpotMeter {...spot} zone={state.selectedZone} />}
            {reading && zone && !compare && (
              <button className={styles.compare} onClick={() => setCompare(true)}>Compare</button>
            )}
            {reading && (
              <button className={styles.resume} onClick={clearMeasurement}>Resume live</button>
            )}
            <output className={styles.status} aria-live="off">{status}</output>
          </>
        ) : (
          <div className={styles.errorOverlay} role="status">
            {error || 'Waiting for camera access…'}
            {error && supported && (
              <button onClick={() => setError('')}>Retry camera</button>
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
          <div className={styles.controls}>
            <button
              disabled={busy}
              onClick={() => void measure(zone ? (spot ?? { x: 0.5, y: 0.5 }) : undefined)}
            >
              {busy ? 'Reading…' : zone ? (spot ? 'Remeasure spot' : 'Meter center') : 'Measure'}
            </button>
            <button disabled={!reading} onClick={() => setReferenceOpen(true)}>
              {offset === null
                ? 'Set reference'
                : 'Offset ' + (offset >= 0 ? '+' : '') + offset.toFixed(1)}
            </button>
          </div>
          <small>
            {compare ? describeSpan(probes, state.gear.latitude) :
              current?.source === 'reference' ? 'Reference estimate (auto exposure may vary)' :
              current?.source === 'camera' ? 'Camera estimate (unverified)' :
              expired ? 'Camera exposure changed. Set a new reference' :
              current && needsAperture ? 'Confirm phone aperture in Settings' :
              reading ? (zone ? 'Choose a target zone or compare spots' : 'Tap to measure again or resume live') :
              zone ? 'Tap a spot or meter the center' : 'Tap to meter the ' + zoom.toFixed(1) + '× frame'}
          </small>
          {referenceOpen && reading && (
            <ReferenceModal
              calibrated={offset !== null}
              onClose={() => setReferenceOpen(false)}
              onApply={(value) => {
                setExpired(false)
                const calibration = value === null ? null : { offset: value - reading.raw, settings: reading.settings }
                setReference(calibration)
                const next = readingFor(reading.raw, reading.estimate, calibration?.offset ?? null, false)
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
