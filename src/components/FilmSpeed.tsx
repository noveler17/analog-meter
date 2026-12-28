import { filmRating } from '../lib/film'
import { useState } from 'react'
import { useLocale } from '../i18n/context'
import { useAppState } from '../state/context'
import { ISODial } from './Dials/ISODial'
import { Modal } from './Modal'
import modal from './Modal.module.css'
import styles from './FilmSpeed.module.css'

interface PickerProps {
  value: number
  change: (value: number) => void
}

function Picker({ value, change }: PickerProps) {
  const { t } = useLocale()
  return (
    <div className={styles.picker}>
      <div className={styles.speeds} role="group" aria-label={t.filmSpeed}>
        {[50, 100, 200, 400, 800, 1600].map(iso => (
          <button key={iso} aria-pressed={value === iso} onClick={() => change(iso)}>{iso}</button>
        ))}
      </div>
      <ISODial value={value} onChange={change} />
    </div>
  )
}

export type Film = { iso: number; expiry?: string }

export function FilmButton({ film, onSelect, capturedEI }: {
  capturedEI?: number
  film?: Film
  onSelect?: (film: Film) => void
}) {
  const { t } = useLocale()
  const state = useAppState()
  const { iso, expiry } = film ?? state
  const ei = capturedEI ?? filmRating(iso, expiry).ei
  const adjusted = !!expiry || capturedEI !== undefined
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={styles.filmButton} data-adjusted={adjusted} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span>{adjusted ? 'ISO ' + iso : t.filmSpeed}</span>
        <strong>{adjusted ? 'EI ' + ei : 'ISO ' + iso} ▾</strong>
      </button>
      {open && <FilmEditor iso={iso} expiry={expiry}
        setISO={onSelect ? (iso, expiry) => onSelect({ iso, expiry }) : state.setISO}
        close={() => setOpen(false)} />}
    </>
  )
}

function FilmEditor({ close, iso, expiry, setISO }: Film & {
  close: () => void
  setISO: (iso: number, expiry?: string) => void
}) {
  const { t } = useLocale()
  const [draft, setDraft] = useState(iso)
  // Returning to the same roll restores its correction unless explicitly unchecked.
  const [correctedISO, setCorrectedISO] = useState(expiry ? iso : null)
  const enabled = correctedISO === draft
  const [year, setYear] = useState(expiry?.slice(0, 4) ?? '')
  const [month, setMonth] = useState(expiry?.slice(5) ?? '12')
  const date = enabled && year ? year + '-' + month : undefined
  const { ei, stops } = filmRating(draft, date)
  const currentYear = new Date().getFullYear()
  function apply(value?: string) {
    setISO(draft, value)
    close()
  }
  return (
    <Modal title={t.filmSpeed} onClose={close}>
      <div className={modal.body}>
        <p className={modal.hint}>{t.filmHelp}</p>
        <Picker value={draft} change={setDraft} />
        <label className={styles.check}>
          <input type="checkbox" checked={enabled} onChange={e => setCorrectedISO(e.target.checked ? draft : null)} />
          {t.adjustSpeed}
        </label>
        {enabled && (
          <>
            <p className={modal.hint}>{t.expiryScope}</p>
            <div className={styles.date}>
              <label className={modal.field}>{t.expiryYear}
                <select className={modal.selectInput} value={year} onChange={e => setYear(e.target.value)}>
                  <option value="">YYYY</option>
                  {Array.from({ length: currentYear - 1899 }, (_, i) =>
                    <option key={i}>{currentYear - i}</option>)}
                </select>
              </label>
              <label className={modal.field}>{t.month}
                <select className={modal.selectInput} value={month} onChange={e => setMonth(e.target.value)}>
                  {Array.from({ length: 12 }, (_, i) =>
                    <option key={i}>{String(i + 1).padStart(2, '0')}</option>)}
                </select>
              </label>
            </div>
            <output className={styles.rating}>
              ISO {draft} {date && `→ ${t.meterAt} EI ${ei} (+${Number(stops.toFixed(1))} EV)`}
            </output>
            <p className={modal.hint}>{t.expiryRule}</p>
          </>
        )}
      </div>
      <footer className={modal.actions}>
        <button className={modal.action} onClick={close}>{t.cancel}</button>
        <button className={modal.primary} disabled={enabled && !date} onClick={() => apply(date)}>
          {t.applySpeed(date ? 'EI ' + ei : 'ISO ' + draft)}
        </button>
      </footer>
    </Modal>
  )
}
