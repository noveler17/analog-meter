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
        <pattern id="sprockets" width="19" height="12" patternUnits="userSpaceOnUse">
          <rect x="5" width="9" height="8" rx="2" fill="var(--bg)" />
        </pattern>
        <linearGradient id="barrel">
          <stop stopColor="#141414" />
          <stop offset=".24" stopColor="#565752" />
          <stop offset=".65" stopColor="#242522" />
          <stop offset="1" stopColor="#090909" />
        </linearGradient>
      </defs>
      <rect x="64" y="16" width="296" height="120" rx="5" fill="#252722" />
      {[24, 120].map(y => <rect key={y} x="80" y={y} width="275" height="8" fill="url(#sprockets)" />)}
      <rect x="100" y="39" width="247" height="74" rx="3" fill="#10130f" />
      <text x="115" y="83" fontSize="19" fill="#dfdfd7">ISO</text>
      <text x="334" y="96" fontSize="56" fontWeight="700" textAnchor="end" fill="#81eb89">{iso}</text>
      <rect x="24" width="42" height="152" rx="5" fill="url(#barrel)" />
      <rect x="2" y="10" width="90" height="132" rx="7" fill="url(#barrel)" />
      <path d="M6 23h81v106H6z" fill="#f3ba46" />
      <path d="M6 23h81v106H6z" fill="url(#barrel)" opacity=".18" />
      <path d="M65 23v106" stroke="#171918" strokeWidth="22" />
      <text transform="translate(38 122) rotate(-90)" fontSize="28" fontWeight="900" letterSpacing="2" fill="#191914">FILM</text>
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
      <Picker value={iso} change={setISO} />
    </div>
  )
}

export function FilmButton() {
  const { t } = useLocale()
  const { iso, setISO } = useAppState()
  const [draft, setDraft] = useState<number | null>(null)
  return (
    <>
      <button className={styles.filmButton} aria-haspopup="dialog" onClick={() => setDraft(iso)}>
        <span>{t.filmSpeed}</span>
        <strong>ISO {iso} ▾</strong>
      </button>
      {draft !== null && (
        <Modal title={t.filmSpeed} onClose={() => setDraft(null)}>
          <div className={modal.body}>
            <p className={modal.hint}>{t.filmHelp}</p>
            <Picker value={draft} change={setDraft} />
          </div>
          <footer className={modal.actions}>
            <button className={modal.action} onClick={() => setDraft(null)}>{t.cancel}</button>
            <button className={modal.primary} onClick={() => {
              setISO(draft)
              setDraft(null)
            }}>{t.apply} ISO {draft}</button>
          </footer>
        </Modal>
      )}
    </>
  )
}
