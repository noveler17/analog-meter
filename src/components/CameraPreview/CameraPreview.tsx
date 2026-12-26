import { useEffect, useRef, useState } from 'react'
import { startCamera, capture } from '../../lib/camera'
import { estimateEV100 } from '../../lib/exposure-engine'
import type { Point } from '../../lib/geometry'
import { ZSysToggle } from '../ZoneSystem/ZSysToggle'
import { SpotMeter } from '../ZoneSystem/SpotMeter'
import { ZoneBar } from '../ZoneSystem/ZoneBar'
import { FocalDial } from '../Dials/FocalDial'
import { useAppState } from '../../state/context'
import { getMainFocalMm } from '../../lib/devices'
import styles from './CameraPreview.module.css'

type Reading = { raw: number; spot?: Point; time: string }

export function CameraPreview({ onRead }: { onRead: (ev: number | null) => void }) {
  const state = useAppState()
  const { zoneSysEnabled: zone, focalLength35mm: mm, device } = state
  const zoom = Math.max(1, mm / getMainFocalMm(device))
  const video = useRef<HTMLVideoElement>(null)
  const sequence = useRef(0)
  const [attempt, retry] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [reading, setReading] = useState<Reading | null>(null)
  const [offset, setOffset] = useState<number | null>(null)
  const reference = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const fail = (message: string) => {
      if (signal.aborted) return
      controller.abort()
      sequence.current++
      setReady(false)
      setBusy(false)
      setError(message)
      setReading(null)
      setOffset(null)
      reference.current?.close()
      onRead(null)
    }
    setError('')
    void startCamera(video.current!, signal, () => fail('Camera disconnected.'))
      .then(() => {
        if (!signal.aborted) setReady(true)
      })
      .catch((err) =>
        fail(
          err.name === 'NotAllowedError'
            ? 'Allow camera access in site settings, then retry.'
            : err.name === 'NotFoundError'
              ? 'No camera found. Connect one or use Manual EV.'
              : 'Camera unavailable. Check permissions and close other camera apps.',
        ),
      )
    const pause = () => {
      if (document.hidden) fail('Camera paused for privacy.')
    }
    document.addEventListener('visibilitychange', pause, { signal })
    const cancel = () => {
      controller.abort()
      sequence.current++
    }
    return cancel
  }, [attempt, onRead])

  useEffect(() => {
    sequence.current++
    setBusy(false)
    setReading(null)
    setNotice('')
    onRead(null)
  }, [zone, mm, onRead])

  async function measure(spot?: Point) {
    if (!ready || !video.current) return
    const id = ++sequence.current
    setBusy(true)
    setNotice('')
    setReading(null)
    onRead(null)
    try {
      const light = await capture(video.current, zoom, spot)
      if (sequence.current !== id) return
      if (light < 0.0005 || light > 0.99) {
        setNotice(light < 0.5 ? 'Too dark to read' : 'Highlights clipped')
        return
      }
      const raw = estimateEV100(light)
      setReading({ raw, spot, time: new Date().toLocaleTimeString([], { hour12: false }) })
      onRead(raw + (offset ?? 0))
    } catch {
      if (sequence.current === id) {
        setReady(false)
        setOffset(null)
        retry((n) => n + 1)
      }
    } finally {
      if (sequence.current === id) setBusy(false)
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
                style={{ width: 100 / zoom + '%', height: 100 / zoom + '%' }}
              />
            )}
            <ZSysToggle enabled={zone} onChange={state.setZoneSysEnabled} />
            {reading?.spot && (
              <SpotMeter
                {...reading.spot}
                zone={state.lastSelectedZone}
                ev={ev!}
                selected
                onSelect={() => void measure(reading.spot)}
              />
            )}
            <output className={styles.status}>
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
            {error && <button onClick={() => retry((n) => n + 1)}>Retry camera</button>}
          </div>
        )}
      </div>
      {ready && (
        <>
          {zone ? (
            <ZoneBar
              orientation="horizontal"
              currentZone={null}
              selectedZone={state.selectedZone}
              onSelectZone={state.setSelectedZone}
            />
          ) : (
            <FocalDial value={mm} onChange={state.setFocalLength35mm} device={device} />
          )}
          <div className={styles.controls}>
            <button
              disabled={busy}
              onClick={() => void measure(zone ? (reading?.spot ?? { x: 0.5, y: 0.5 }) : undefined)}
            >
              {busy ? 'Reading…' : zone ? (reading ? 'Remeasure spot' : 'Meter center') : 'Measure'}
            </button>
            <button
              disabled={!reading}
              onClick={() => {
                reference.current?.querySelector('form')?.reset()
                reference.current?.showModal()
              }}
            >
              {offset === null
                ? 'Set reference'
                : 'Offset ' + (offset >= 0 ? '+' : '') + offset.toFixed(1)}
            </button>
          </div>
          <small>
            {offset === null ? 'Uncalibrated' : 'Estimate only'} · Auto exposure can distort
            readings.
          </small>
          <dialog ref={reference} aria-label="Reference EV">
            <form
              method="dialog"
              onSubmit={(e) => {
                if (!reading) return
                const value = Number(new FormData(e.currentTarget).get('ev'))
                setOffset(value - reading.raw)
                onRead(value)
              }}
            >
              <label>
                Reference EV at ISO 100
                <input
                  required
                  type="number"
                  step="0.1"
                  name="ev"
                  min="-10"
                  max="25"
                  placeholder="e.g. 12.3"
                />
              </label>
              <p>
                Enter a trusted reading for the same area and light. This offset lasts until the
                camera closes. Check it again when lighting changes.
              </p>
              <button type="button" onClick={() => reference.current?.close()}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setOffset(null)
                  onRead(reading?.raw ?? null)
                  reference.current?.close()
                }}
              >
                Reset
              </button>
              <button>Apply</button>
            </form>
          </dialog>
        </>
      )}
    </>
  )
}
