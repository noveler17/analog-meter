import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import modal from './Modal.module.css'

interface Props {
  seconds: number
  onClose: () => void
}

export function ExposureTimer({ seconds, onClose }: Props) {
  const [power, setPower] = useState('1')
  const [deadline, setDeadline] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const duration = Math.round(seconds ** Number(power) * 1000)
  const valid = Number(power) >= 1 && Number.isSafeInteger(duration) && duration > 0
  const remaining = deadline === null ? duration : Math.max(0, deadline - now)
  const running = deadline !== null && remaining > 0

  useEffect(() => {
    if (!running) return
    // A suspended tab can miss ticks. Recalculate against the original deadline.
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 50)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [running])

  function close() {
    if (!running || window.confirm('Stop the exposure timer?')) onClose()
  }

  return (
    <Modal title="Exposure timer" onClose={close}>
      <div className={modal.body}>
        <div role="timer" style={{ font: 'bold var(--size-2xl) var(--font-mono)', color: 'var(--green)' }}>
          {valid ? (Math.ceil(remaining / 100) / 10).toFixed(1) + ' s' : 'Invalid time'}
        </div>
        <strong role="status">
          {running ? 'Exposing…' : deadline !== null ? 'Close shutter' : 'Start when you open the shutter'}
        </strong>
        {deadline === null && (
          <>
            <label className={modal.field}>
              Film exponent
              <input type="number" inputMode="decimal" className={modal.input} min="1" step="any"
                value={power} onChange={event => setPower(event.target.value)} aria-invalid={!valid} />
            </label>
            <p className={modal.hint}>
              Metered {Number(seconds.toFixed(2))} s. Use 1 for no correction.
              Only enter a film exponent if its data sheet specifies time in seconds raised to that power.
            </p>
          </>
        )}
        {deadline === null && !valid && <span role="alert">Enter a valid exponent of 1 or more.</span>}
        <p className={modal.hint}>Keep this screen open. Operate the shutter manually.</p>
      </div>
      <footer className={modal.actions}>
        {deadline === null ? (
          <button type="button" className={modal.primary} disabled={!valid} onClick={() => {
            const start = Date.now()
            setNow(start)
            setDeadline(start + duration)
          }}>Start</button>
        ) : (
          <button type="button" className={modal.action} onClick={() => setDeadline(null)}>Reset</button>
        )}
      </footer>
    </Modal>
  )
}
