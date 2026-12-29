import { exposureChange, filmRating, meteringSpeed, type Film } from '../lib/film'
import { ISO_VALUES } from '../tokens'
import { useId, useState } from 'react'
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

export function FilmButton({ film, onSelect, capturedEI, ec }: {
  capturedEI?: number
  film?: Film
  ec: number
  onSelect?: (film: Film) => void
}) {
  const { t } = useLocale()
  const state = useAppState()
  const { iso, expiry, manualEI } = film ?? state
  const ei = capturedEI ?? meteringSpeed(film ?? state)
  const adjusted = !!expiry || ei !== iso
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={styles.filmButton} data-adjusted={adjusted} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span>{adjusted ? 'ISO ' + iso : t.filmSpeed}</span>
        <strong>{adjusted ? 'EI ' + ei : 'ISO ' + iso} ▾</strong>
      </button>
      {open && <FilmEditor iso={iso} expiry={expiry} ec={ec}
        manualEI={expiry ? undefined : manualEI ?? capturedEI}
        onSelect={onSelect ?? state.setFilm} close={() => setOpen(false)} />}
    </>
  )
}

// Prefer the two slower and one faster full stops. Keep the full scale available.
function quickRatings(iso: number): number[] {
  const index = ISO_VALUES.findIndex(value => value === iso)
  return [-3, 3, -6, 6, -9, 9].map(offset => ISO_VALUES[index + offset])
    .filter(Boolean).slice(0, 3).sort((a, b) => a - b)
}

function FilmEditor({ close, iso, expiry, manualEI, ec, onSelect }: Film & {
  close: () => void
  ec: number
  onSelect: (film: Film) => void
}) {
  const { t } = useLocale()
  const [draft, setDraft] = useState(iso)
  const [direct, setDirect] = useState(manualEI)
  const [expanded, setExpanded] = useState(!!manualEI)
  const optionsId = useId()
  // Returning to the same roll restores its date unless another rating was chosen.
  const [correctedISO, setCorrectedISO] = useState(expiry ? iso : null)
  const enabled = correctedISO === draft
  const [year, setYear] = useState(expiry?.slice(0, 4) ?? '')
  const [month, setMonth] = useState(expiry?.slice(5) ?? '12')
  const date = enabled && year ? year + '-' + month : undefined
  const { ei: estimated, stops } = filmRating(draft, date)
  const ei = direct ?? estimated
  const difference = exposureChange(draft, ei, ec)
  const quick = quickRatings(draft)
  const custom = !!direct && !quick.includes(direct)
  const speed = direct || date ? 'EI ' + ei : 'ISO ' + draft
  const summary = enabled && !date ? t.expiryDate : direct || date ? speed : t.sameSpeed
  const currentYear = new Date().getFullYear()
  function changeISO(value: number) {
    if (value === draft) return
    setDraft(value)
    setDirect(undefined)
    setExpanded(false)
  }
  function rate(value: number) {
    setCorrectedISO(null)
    setDirect(value === draft ? undefined : value)
  }
  function apply() {
    onSelect({ iso: draft, expiry: date, manualEI: direct })
    close()
  }
  return (
    <Modal title={t.filmSpeed} onClose={close}>
      <div className={modal.body + ' ' + styles.body}>
        <b>{t.filmHelp}</b>
        <Picker value={draft} change={changeISO} />
        <div className={styles.header}>
          <button className={styles.summary} aria-expanded={expanded} aria-controls={optionsId}
            onClick={() => setExpanded(!expanded)}>
            {t.meterAt}
            <span>{!expanded && summary}</span>
          </button>
          {expanded && <select aria-label={t.otherEI} className={modal.selectInput} data-custom={custom}
            value={custom ? direct : ''} onChange={e => rate(Number(e.target.value))}>
            <option disabled value="">{t.otherEI}</option>
            {ISO_VALUES.filter(value => value !== draft && !quick.includes(value)).map(value =>
              <option key={value} value={value}>EI {value}</option>)}
          </select>}
        </div>
        <div id={optionsId} hidden={!expanded}>
          {expanded && <div className={styles.options} role="group" aria-label={t.meterAt}>
            <button aria-pressed={!enabled && !direct} onClick={() => rate(draft)}>{t.sameSpeed}</button>
            {quick.map(value => <button key={value} aria-pressed={direct === value}
              onClick={() => rate(value)}>EI {value}</button>)}
          </div>}
        </div>
        {!enabled && (expanded || direct || ec !== 0) && (
          <div className={styles.effect} role="status" aria-atomic="true">
            {(direct || ec !== 0) && <>
              <span>{ec ? t.withEC : t.filmDifference}</span>
              <b>{difference ? t.exposureStops(difference) : t.sameExposure}</b>
            </>}
          </div>
        )}
        <label className={styles.check}>
          <input type="checkbox" checked={enabled} onChange={e => {
            setCorrectedISO(e.target.checked ? draft : null)
            setDirect(undefined)
            setExpanded(false)
          }} />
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
      <footer className={modal.actions + ' ' + styles.actions}>
        <button className={modal.action} onClick={close}>{t.cancel}</button>
        <button className={modal.primary} disabled={enabled && !date} onClick={apply}
          aria-label={t.applySpeed(speed)}>{t.apply}</button>
      </footer>
    </Modal>
  )
}
