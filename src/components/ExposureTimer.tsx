import { useLocale } from '../i18n/context'
import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import modal from './Modal.module.css'

interface Props {
  seconds: number
  onClose: () => void
}

export function ExposureTimer({ seconds, onClose }: Props) {
  const { t } = useLocale()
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
    if (!running || window.confirm(t.stopTimer)) onClose()
  }

  return (
    <Modal title={t.timer} onClose={close}>
      <div className={modal.body}>
        <div role="timer" style={{ font: 'bold var(--size-2xl) var(--font-mono)', color: 'var(--green)' }}>
          {valid ? (Math.ceil(remaining / 100) / 10).toFixed(1) + ' s' : t.invalidTime}
        </div>
        <strong role="status">
          {running ? t.exposing : deadline !== null ? t.closeShutter : t.startHint}
        </strong>
        {deadline === null && (
          <>
            <label className={modal.field}>
              {t.exponent}
              <input type="number" inputMode="decimal" className={modal.input} min="1" step="any"
                value={power} onChange={event => setPower(event.target.value)} aria-invalid={!valid} />
            </label>
            <p className={modal.hint}>
              {t.timerHelp(Number(seconds.toFixed(2)))}
            </p>
          </>
        )}
        {deadline === null && !valid && <span role="alert">{t.invalidExponent}</span>}
        <p className={modal.hint}>{t.timerHint}</p>
      </div>
      <footer className={modal.actions}>
        {deadline === null ? (
          <button type="button" className={modal.primary} disabled={!valid} onClick={() => {
            const start = Date.now()
            setNow(start)
            setDeadline(start + duration)
          }}>{t.start}</button>
        ) : (
          <button type="button" className={modal.action} onClick={() => setDeadline(null)}>{t.reset}</button>
        )}
      </footer>
    </Modal>
  )
}
