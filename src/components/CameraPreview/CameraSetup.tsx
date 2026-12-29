import { Group } from '../ComboPairs/SettingsModal'
import { useState, type ReactNode } from 'react'
import { useLocale } from '../../i18n/context'
import type { CameraReading } from '../../lib/camera'
import modal from '../Modal.module.css'
import styles from './CameraTabs.module.css'

interface Props {
  current: CameraReading | null
  aperture?: number
  automatic?: boolean
  reported?: boolean
  applyLens: (value?: number) => void
  freeze: () => void
  relative: () => void
  reset: () => void
  offset: number | null
  reference: ReactNode
  busy: boolean
  expired: boolean
  recovery: string | null
}

export function CameraSetup({ current, aperture, automatic, reported, applyLens, freeze, relative, reset, offset,
  reference, busy, expired, recovery }: Props) {
  const { t } = useLocale()
  const [draft, setDraft] = useState(aperture?.toString() ?? '')
  const [external, setExternal] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const needsLens = current?.needsAperture && offset === null
  const lens = !external && !automatic && (needsLens || aperture !== undefined || draft !== '' || invalid)
  const ready = current?.ev != null
  const applied = aperture !== undefined
  const change = (value?: number) => {
    setInvalid(false)
    setDraft(value?.toString() ?? '')
    applyLens(value)
  }

  if (!current && !reference && !lens && !external && !automatic && !expired && !busy) return null
  if (reference) return <div className={styles.setup} data-calibration>{reference}</div>
  return (
    <div className={styles.setup} data-calibration={external || undefined}>
      {automatic && aperture && <div className={styles.row}>
        <strong>{reported ? t.detectedLens : t.savedLens} f/{aperture}</strong>
        {!reported && <button className={styles.link} onClick={() => change()}>{t.release}</button>}
      </div>}
      {expired && <strong role="status">{t.expired}</strong>}
      {external && recovery && <p>{recovery}</p>}
      {!current && !lens ? (
        <>
          {(busy || (external && !recovery)) && <p>{busy ? t.reading : t.liveWaiting}</p>}
          {external && !busy && <button className={styles.link} onClick={() => setExternal(false)}>{t.cancel}</button>}
        </>
      ) : lens ? (
        <>
          <h2>{t.phoneAperture}</h2>
          <p>{t.lensHint}</p>
          <form className={styles.entry} onSubmit={e => {
            e.preventDefault()
            if (!invalid && draft && (needsLens || applied)) change(Number(draft))
          }}>
            <input type="number" inputMode="decimal" step="any" min="0.7" max="32"
              className={modal.input} aria-label={t.phoneAperture} placeholder="f/ 1.8"
              value={draft} aria-invalid={invalid} onChange={e => {
                setInvalid(!e.currentTarget.validity.valid)
                setDraft(e.currentTarget.value)
              }} />
            <button className={modal.primary} disabled={!draft || invalid || (!needsLens && !applied)}>{t.useLens}</button>
          </form>
          {invalid && <p role="alert">{t.invalidPhone}</p>}
          {applied && <button className={styles.link} onClick={() => change()}>{t.release} f/{aperture}</button>}
          {!applied && <button className={styles.link} onClick={() => setExternal(true)}>{t.useReference}</button>}
        </>
      ) : ready && !external ? (
        <>
          {offset !== null && <div className={styles.row}>
            <strong>{t.offset + ' ' + (offset >= 0 ? '+' : '') + offset.toFixed(1) + ' EV'}</strong>
            <button className={styles.link} onClick={reset}>{t.release}</button>
          </div>}
          {offset === null ? (
            <Group title={t.calibrate} detail="">
              <p>{t.referenceHint}</p>
              <button className={styles.link} onClick={current.live ? () => setExternal(true) : freeze}>{t.reference}</button>
            </Group>
          ) : <button className={styles.link} onClick={current.live ? () => setExternal(true) : freeze}>{t.adjustReference}</button>}
        </>
      ) : (
        <>
          <p>
            {current?.live ? t.freezeHint : t.needReference}
          </p>
          <div className={styles.entry}>
            <button className={modal.primary} disabled={busy} onClick={freeze}>
              {busy ? t.reading : !current?.live ? t.reference : t.freeze}
            </button>
            {external ? <button className={styles.link} onClick={() => setExternal(false)}>{t.cancel}</button> :
              <button className={styles.link} disabled={busy} onClick={relative}>{t.relativeOnly}</button>}
          </div>
        </>
      )}
    </div>
  )
}
