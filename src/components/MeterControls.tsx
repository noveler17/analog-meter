import type { ReactNode } from 'react'
import { useLocale } from '../i18n/context'
import { useAppState } from '../state/context'
import type { Review } from '../state/useRecall'
import { ZONE_ROMAN, type ZoneIndex } from '../types'
import { ComboPairsList } from './ComboPairs/ComboPairsList'
import { ECDial } from './Dials/ECDial'
import { FilmButton } from './FilmSpeed'
import modal from './Modal.module.css'
import styles from './MeterLog.module.css'
import panel from './CameraPreview/CameraTabs.module.css'

export function RecalledPairs({ review, camera = false }: { review: Review; camera?: boolean }) {
  const { t } = useLocale()
  const { result, select, setReference } = review
  if (result) return (
    <ComboPairsList camera={camera} reading={null} ev={result.ev}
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

export function CameraAdjustment({ review, zoneBar }: { review?: Review; zoneBar?: ReactNode }) {
  return <div className={panel.lower}>{zoneBar ?? <Compensation review={review} />}</div>
}

export function MeterControls({ review, zone, header }: {
  review?: Review
  zone?: ZoneIndex
  header?: ReactNode
}) {
  const { t } = useLocale()
  const state = useAppState()
  const area = review?.capture.area
  const ec = zone !== undefined ? 0 : area && 'ec' in area ? area.ec : state.ec
  return (
    <footer className={panel.actions}>
      {header ?? (zone ? <small>{t.zone} {ZONE_ROMAN[zone]} ({zone - 5} EV)<br/>{t.pausedEC}</small> : <Compensation review={review} />)}
      <FilmButton ec={ec} film={review?.film ?? review?.capture} capturedEI={review?.capture.ei} onSelect={review?.setFilm} />
    </footer>
  )
}
