import { useCallback, useEffect, useRef, useState } from 'react'
import { startCamera, capture } from '../../lib/camera'
import { estimateEV100 } from '../../lib/exposure-engine'
import type { Point } from '../../lib/geometry'
import { ZSysToggle } from '../ZoneSystem/ZSysToggle'
import { SpotMeter } from '../ZoneSystem/SpotMeter'
import { ZoneBar } from '../ZoneSystem/ZoneBar'
import { FocalDial } from '../Dials/FocalDial'
import { useAppState } from '../../state/context'
import { getMainFocalMm } from '../../lib/devices'
import { ReferenceModal } from './ReferenceModal'
import styles from './CameraPreview.module.css'

type Reading = { raw: number; time: string }

export function CameraPreview({ onRead }: { onRead: (ev: number | null) => void }) {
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
  const [offset, setOffset] = useState<number | null>(null)
  const [referenceOpen, setReferenceOpen] = useState(false)

  const clearMeasurement = useCallback(() => {
    pending.current = undefined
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
    setOffset(null)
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

  async function measure(target?: Point) {
    if (!ready || !video.current) return
    const id = Symbol()
    pending.current = id
    setSpot(target)
    setBusy(true)
    setNotice('')
    setReading(null)
    onRead(null)
    try {
      const light = await capture(video.current, zoom, target)
      if (pending.current !== id) return
      if (light < 0.0005 || light > 0.99) {
        setNotice(light < 0.5 ? 'Too dark to read' : 'Highlights clipped')
        return
      }
      const raw = estimateEV100(light)
      setReading({ raw, time: new Date().toLocaleTimeString([], { hour12: false }) })
      onRead(raw + (offset ?? 0))
    } catch {
      if (pending.current === id) {
        endSession('Frame unavailable. Retry and check your reference.')
      }
    } finally {
      if (pending.current === id) setBusy(false)
    }
  }

  const ev = reading && reading.raw + (offset ?? 0)
  return (
    <>
      <div
        className={styles.preview}
        onClick={(e) => {
          if (!zone || e.target !== e.currentTarget) return
          const rect = e.currentTarget.getBoundingClientRect()
          void measure({
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
          })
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
                  borderRadius: `max(2px, var(--preview-radius) / ${zoom})`,
                }}
              />
            )}
            <ZSysToggle enabled={zone} onChange={state.setZoneSysEnabled} />
            {spot && <SpotMeter {...spot} zone={state.selectedZone} />}
            <output className={styles.status} data-top={spot && spot.y > 0.6}>
              {notice ||
                (busy
                  ? 'Reading…'
                  : ev !== null
                    ? '≈ ' + ev.toFixed(1) + ' EV₁₀₀ · ' + reading?.time
                    : zone
                      ? 'Tap a spot or measure center'
                      : 'Frame average · ' + zoom.toFixed(1) + '×')}
            </output>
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
            {offset === null ? 'Uncalibrated' : 'Estimate only'} · Auto exposure can distort
            readings.
          </small>
          {referenceOpen && reading && (
            <ReferenceModal
              calibrated={offset !== null}
              onClose={() => setReferenceOpen(false)}
              onApply={(value) => {
                setOffset(value === null ? null : value - reading.raw)
                onRead(value ?? reading.raw)
                setReferenceOpen(false)
              }}
            />
          )}
        </>
      )}
    </>
  )
}
