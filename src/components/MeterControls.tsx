import { useLocale } from '../i18n/context'
import app from '../App.module.css'
import type { ReactNode } from 'react'
import { useAppState } from '../state/context'
import type { Review } from '../state/useRecall'
import type { ZoneIndex } from '../types'
import { ComboPairsList } from './ComboPairs/ComboPairsList'
import { ECDial } from './Dials/ECDial'
import { FilmButton } from './FilmSpeed'
import modal from './Modal.module.css'
import styles from './MeterLog.module.css'
import panel from './CameraPreview/CameraTabs.module.css'

export function RecalledPairs({ review }: { review: Review }) {
  const { t } = useLocale()
  const { result, select, setReference } = review
  if (result) return (
    <ComboPairsList reading={null} ev={result.ev}
      pairs={result.pairs} selection={result.selection} setSelection={select}
      saved={{ gear: result.gear, changeAxis: (axis, value) => select(value, axis) }} />
  )
  return (
    <form className={styles.reference} onSubmit={event => {
      event.preventDefault()
      setReference(Number(new FormData(event.currentTarget).get('ev')))
    }}>
      <p>{t.savedRelative}</p>
      <label>{t.referenceEV}
        <input className={modal.input} name="ev" type="number" min="-10" max="25" step="0.1"
          placeholder={t.example} required />
      </label>
      <button className={modal.primary}>{t.apply}</button>
    </form>
  )
}

function Compensation({ review }: { review?: Review }) {
  const state = useAppState()
  const area = review?.capture.area
  return <ECDial value={area && 'ec' in area ? area.ec : state.ec} onChange={review?.setEC ?? state.setEC} />
}

export function MeterAdjustment({ review, zoneBar }: { review?: Review; zoneBar?: ReactNode }) {
  return <div className={panel.lower}>{zoneBar ?? <Compensation review={review} />}</div>
}

export function MeterControls({ filtering, review, zone, source, status }: {
  filtering: boolean
  review?: Review
  zone?: ZoneIndex
  source: ReactNode
  status?: ReactNode
}) {
  const state = useAppState()
  if (filtering) return <header className={panel.filter}>{source}</header>
  const area = review?.capture.area
  const ec = zone !== undefined ? 0 : area && 'ec' in area ? area.ec : state.ec
  return (
    <header className={panel.actions}>
      {source}
      {status ?? <span />}
      <div className={panel.film}>
        <FilmButton ec={ec} film={review?.film ?? review?.capture} capturedEI={review?.capture.ei} onSelect={review?.setFilm} />
      </div>
    </header>
  )
}

export function BrowseSummary({ settings, count, latest }: { settings: boolean; count: number; latest?: number }) {
  const { t, language } = useLocale()
  const { iso, ei } = useAppState()
  if (!settings && !count) return null
  return (
    <div className={app.context}>
      <span>{settings ? t.filmSpeed : t.log}</span>
      <strong>{settings ? 'ISO ' + iso : t.recordCount(count)}</strong>
      <span>{settings ? (ei === iso ? t.sameSpeed : 'EI ' + ei) :
        latest && t.latestRecord(new Date(latest).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' }))}</span>
    </div>
  )
}
