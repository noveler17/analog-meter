import { useCallback, useEffect, useRef, useState } from 'react'
import { startCamera, capture, freezePreview, spotLight, exposureSettings, changedExposure } from '../../lib/camera'
import { ZONE_ROMAN } from '../../types'
import { clipping, previewStops, classifyZoneByEV } from '../../lib/exposure-engine'
import type { Point } from '../../lib/geometry'
import { ZSysToggle } from '../ZoneSystem/ZSysToggle'
import { SpotMeter } from '../ZoneSystem/SpotMeter'
import { ZoneBar } from '../ZoneSystem/ZoneBar'
import { FocalDial } from '../Dials/FocalDial'
import { useAppState } from '../../state/context'
import { getMainFocalMm } from '../../lib/devices'
import { ReferenceModal } from './ReferenceModal'
import styles from './CameraPreview.module.css'

type Reading = { raw: number; id: number; settings: ReturnType<typeof exposureSettings>; image?: HTMLCanvasElement }
type Props = {
  onRead: (ev: number | null) => void
  record: (id: number, stops: number, absolute: number | null) => void
}

function describe(raw: number, offset: number | null) {
  return offset === null ? raw.toFixed(1) + ' stops vs 18%' : '≈ ' + (raw + offset).toFixed(1) + ' EV₁₀₀'
}

export function CameraPreview({ onRead, record }: Props) {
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

  const [live, setLive] = useState('')
  const [compare, setCompare] = useState(false)
  const [probe, setProbe] = useState<{ point: Point; light: number }>()
  const frozen = useRef<HTMLCanvasElement>(null)

  const clearMeasurement = useCallback(() => {
    pending.current = undefined
    setLive('')
    setCompare(false)
    setProbe(undefined)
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
    setError(message)
    setReference(null)
    setExpired(false)
  }, [clearMeasurement])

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
  }, [error, endSession, supported])

  // Frame size only affects the average, never the spot sample.
  const frame = zone ? null : mm
  useEffect(clearMeasurement, [frame, clearMeasurement])

  useEffect(() => {
    if (!ready || reading || busy || notice) return
    let stopped = false
    async function sample() {
      try {
        if (reference && changedExposure(reference.settings, exposureSettings(video.current!))) {
          setReference(null)
          setExpired(true)
          setLive('')
          return
        }
        const light = await capture(video.current!, zoom, zone ? { x: 0.5, y: 0.5 } : undefined, true)
        if (!stopped) setLive(clipping(light) || describe(previewStops(light), offset))
      } catch {
        if (!stopped) setLive('Waiting for frame…')
      }
    }
    void sample()
    const timer = window.setInterval(sample, 350)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [ready, reading, busy, notice, zoom, zone, offset, reference])

  useEffect(() => {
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
    setProbe(undefined)
    setSpot(target)
    setLive('')
    setBusy(true)
    setNotice('')
    setReading(null)
    onRead(null)
    try {
      const settings = exposureSettings(video.current)
      const stale = reference && changedExposure(reference.settings, settings)
      if (stale) {
        setReference(null)
        setExpired(true)
      }
      const image = target ? freezePreview(video.current) : undefined
      const light = image && target ? spotLight(image, target) : await capture(video.current, zoom)
      if (pending.current !== id) return
      if (clipping(light)) {
        setNotice(clipping(light))
        return
      }
      const raw = previewStops(light)
      const timestamp = Date.now()
      const absolute = stale || offset === null ? null : raw + offset
      setReading({ raw, id: timestamp, image, settings })
      onRead(absolute)
      record(timestamp, raw, absolute)
    } catch {
      if (pending.current === id) {
        endSession('Frame unavailable. Retry and check your reference.')
      }
    } finally {
      if (pending.current === id) setBusy(false)
    }
  }

  const delta = probe && reading && !clipping(probe.light) ? previewStops(probe.light) - reading.raw : null
  const mapped = delta === null ? null : classifyZoneByEV(delta + state.selectedZone, 5)
  const comparison = mapped !== null && delta !== null
    ? 'Zone ' + ZONE_ROMAN[mapped] + ' · ' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' EV'
    : probe ? clipping(probe.light) : 'Tap to compare'
  const status = compare ? comparison : notice || (busy ? 'Reading…' : reading
    ? 'Held · ' + describe(reading.raw, offset)
    : 'Live · ' + (live || 'Waiting…'))
  return (
    <>
      <div
        className={styles.preview}
        onClick={(e) => {
          if (!zone || e.target !== e.currentTarget) return
          const rect = e.currentTarget.getBoundingClientRect()
          const point = {
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          }
          if (compare && reading?.image) {
            setProbe({ point, light: spotLight(reading.image, point) })
          } else void measure(point)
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
            {compare && <canvas className={styles.frozen} ref={frozen} />}
            <ZSysToggle enabled={zone} onChange={state.setZoneSysEnabled} />
            {spot && <SpotMeter {...spot} zone={state.selectedZone} />}
            {probe && mapped !== null && <SpotMeter {...probe.point} zone={mapped} />}
            {reading && (
              <button className={styles.resume} onClick={() => {
                if (zone && !compare) setCompare(true)
                else clearMeasurement()
              }}>{zone && !compare ? 'Compare' : 'Resume live'}</button>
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
            {compare ? 'Frozen frame · Tap another point to compare' :
              offset !== null ? 'Estimate only · Auto exposure may bias EV' :
              expired ? 'Camera exposure changed · Set a new reference' :
              reading ? 'Set reference for shutter and aperture' :
              zone ? 'Tap a spot or meter the center' : 'Frame ' + zoom.toFixed(1) + '× · Measure, then set reference'}
          </small>
          {referenceOpen && reading && (
            <ReferenceModal
              calibrated={offset !== null}
              onClose={() => setReferenceOpen(false)}
              onApply={(value) => {
                setExpired(false)
                setReference(value === null ? null : { offset: value - reading.raw, settings: reading.settings })
                onRead(value)
                record(reading.id, reading.raw, value)
                setReferenceOpen(false)
              }}
            />
          )}
        </>
      )}
    </>
  )
}
