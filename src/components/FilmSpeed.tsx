import { ControlIcon } from './ControlIcon'
import { filmRating } from '../lib/film'
import { useState } from 'react'
import { useLocale } from '../i18n/context'
import { useAppState } from '../state/context'
import { ISODial } from './Dials/ISODial'
import { Modal } from './Modal'
import modal from './Modal.module.css'
import styles from './FilmSpeed.module.css'

function FilmStrip({ iso }: { iso: number }) {
  return (
    <svg className={styles.strip} viewBox="0 0 360 152" aria-hidden="true">
      <defs>
        <linearGradient id="barrel">
          <stop stopColor="#141414" />
          <stop offset=".24" stopColor="#565752" />
          <stop offset=".65" stopColor="#242522" />
          <stop offset="1" stopColor="#090909" />
        </linearGradient>
      </defs>
      <rect x="64" y="16" width="296" height="120" rx="5" fill="#363b37" />
      {[24, 120].map(y => <g key={y}>
        {Array.from({ length: 14 }, (_, i) => <rect key={i} x={97 + i * 19} y={y} width="9" height="8" rx="2" fill="var(--bg)" />)}
      </g>)}
      <rect x="100" y="39" width="247" height="74" rx="3" fill="#101a15" />
      <text x="115" y="83" fontSize="20" fill="#dfdfd7">ISO</text>
      <text x="334" y="96" fontSize={iso > 9999 ? 52 : 62} fontWeight="700" textAnchor="end" fill="var(--signal)">{iso}</text>
      <rect x="24" width="42" height="152" rx="5" fill="url(#barrel)" />
      <rect x="2" y="10" width="90" height="132" rx="7" fill="url(#barrel)" />
      <path d="M6 23h81v106H6z" fill="#ffcb50" />
      <path d="M6 23h81v106H6z" fill="url(#barrel)" opacity=".10" />
      <path d="M6 23h81v7H6z" fill="#ff7849" />
      <path d="M6 30h81v5H6z" fill="#fff1b4" />
      <path d="M65 23v106" stroke="#171918" strokeWidth="22" />
      <text transform="translate(38 123) rotate(-90)" fontSize="26" fontWeight="900" letterSpacing="2" fill="#191914">FILM</text>
      {[0,1,2,3,4,5,6,7,8,9].map(i => <rect key={i} x={i % 3 ? 59 : 64} y={30+i*10} width={i % 3 ? 12 : 7} height={i % 2 ? 3 : 5} fill="#d8d8cc" />)}
    </svg>
  )
}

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

export function FilmStart() {
  const { t } = useLocale()
  const { iso, setISO } = useAppState()
  return (
    <div className={styles.start}>
      <FilmStrip iso={iso} />
      <div className={styles.prompt}>
        <h1>{t.filmSpeed}</h1>
        <p>{t.filmHelp}</p>
      </div>
      <Picker value={iso} change={value => { if (value !== iso) setISO(value) }} />
      <FilmButton launch />
    </div>
  )
}

export type Film = { iso: number; expiry?: string }

export function FilmButton({ launch = false, film, onSelect }: {
  launch?: boolean
  film?: Film
  onSelect?: (film: Film) => void
}) {
  const { t } = useLocale()
  const state = useAppState()
  const { iso, expiry } = film ?? state
  const { ei } = filmRating(iso, expiry)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={launch ? styles.expiry : styles.filmButton} data-adjusted={!!expiry} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {launch ? (
          <><ControlIcon name="calendar" />{expiry ? `${t.expiryDate} ${expiry} → EI ${ei}` : t.expiredFilm} ▾</>
        ) : (
          <>
            <span>{expiry ? 'ISO ' + iso : t.filmSpeed}</span>
            <strong>{expiry ? 'EI ' + ei : 'ISO ' + iso} ▾</strong>
          </>
        )}
      </button>
      {open && <FilmEditor launch={launch} iso={iso} expiry={expiry}
        setISO={onSelect ? (iso, expiry) => onSelect({ iso, expiry }) : state.setISO}
        close={() => setOpen(false)} />}
    </>
  )
}

function FilmEditor({ launch, close, iso, expiry, setISO }: Film & {
  launch: boolean
  close: () => void
  setISO: (iso: number, expiry?: string) => void
}) {
  const { t } = useLocale()
  const [draft, setDraft] = useState(iso)
  // Returning to the same roll restores its correction unless explicitly unchecked.
  const [correctedISO, setCorrectedISO] = useState(expiry ? iso : null)
  const enabled = launch || correctedISO === draft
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
    <Modal title={launch ? t.expiredFilm : t.filmSpeed} onClose={close}>
      <div className={modal.body}>
        {!launch && (
          <>
            <p className={modal.hint}>{t.filmHelp}</p>
            <Picker value={draft} change={setDraft} />
            <label className={styles.check}>
              <input type="checkbox" checked={enabled} onChange={e => setCorrectedISO(e.target.checked ? draft : null)} />
              {t.adjustSpeed}
            </label>
          </>
        )}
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
            {launch && expiry && <button className={modal.action} onClick={() => apply()}>{t.boxSpeed(iso)}</button>}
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
