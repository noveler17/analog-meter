import { useLocale } from '../i18n/context'
import { savedExposure, type SavedConditions } from '../lib/saved-exposure'
import type { Entry, useMeterLog } from '../state/useMeterLog'
import { ComboPairsList } from './ComboPairs/ComboPairsList'
import modal from './Modal.module.css'
import styles from './MeterLog.module.css'

interface Props {
  entry: Entry
  capture: SavedConditions
  choose: ReturnType<typeof useMeterLog>['choose']
  back: () => void
  resume?: () => void
  held?: boolean
  manual?: boolean
}

export function SavedExposure({ entry, capture, choose, back, resume, held, manual }: Props) {
  const { t, language } = useLocale()
  const result = savedExposure(entry, capture)
  const referenceEV = entry.choice?.referenceEV
  const save = (value: number | null, hold = result?.gear.hold ?? capture.gear.hold) =>
    choose(entry.id, { hold, value, referenceEV })
  return (
    <div className={styles.detail}>
      <div className={styles.top}>
        <button type="button" autoFocus={!resume} onClick={back}>‹ {t.backLog}</button>
        <strong>{new Date(entry.id).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}&emsp;ISO {capture.iso}
          {capture.ei && ' / EI ' + capture.ei}</strong>
      </div>
      {!entry.capture && <small>{t.legacyGear}</small>}
      {result ? (
        <ComboPairsList camera reading={null} ev={result.ev}
          pairs={result.pairs} selection={result.selection} setSelection={save}
          saved={{ gear: result.gear, changeAxis: (axis, value) => save(value, axis) }} />
      ) : (
        <form className={styles.reference} onSubmit={event => {
          event.preventDefault()
          const referenceEV = Number(new FormData(event.currentTarget).get('ev'))
          choose(entry.id, { hold: capture.gear.hold, value: null, referenceEV })
        }}>
          <p>{t.savedRelative}</p>
          <label>{t.referenceEV}
            <input className={modal.input} name="ev" type="number" min="-10" max="25" step="0.1"
              placeholder={t.example} required />
          </label>
          <button className={modal.primary}>{t.apply}</button>
        </form>
      )}
      <div className={styles.bottom}>
        {referenceEV != null && <button onClick={() => choose(entry.id, { hold: capture.gear.hold, value: null })}>
          {t.release} EV {referenceEV}
        </button>}
        {resume && <button className={modal.primary} onClick={resume}>{manual ? t.backManual : held ? t.backHeld : t.backCamera}</button>}
      </div>
    </div>
  )
}
