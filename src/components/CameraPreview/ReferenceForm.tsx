import { useLocale } from '../../i18n/context'
import { useState } from 'react'
import { F_STOP_VALUES, ISO_VALUES, SHUTTER_VALUES } from '../../tokens'
import { formatAperture, formatShutter } from '../../lib/exposure-engine'
import styles from './CameraTabs.module.css'
import modal from '../Modal.module.css'

interface ReferenceFormProps {
  initialEV: number | null
  setup?: boolean
  calibrated: boolean
  onApply: (reference: number | null) => void
  onClose: () => void
}

export function ReferenceForm({ initialEV, setup, calibrated, onApply, onClose }: ReferenceFormProps) {
  const { t } = useLocale()
  const [source, setSource] = useState('ev')
  const [ev, setEV] = useState(() => initialEV !== null && initialEV >= -10 && initialEV <= 25
    ? initialEV.toFixed(1) : '')
  return (
    <>
      <h2>{!calibrated && <span className={styles.step}>2/2</span>}{t.referenceTitle}</h2>
      <form
        className={modal.form} aria-label={t.referenceTitle}
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          if (source === 'ev') return onApply(Number(data.get('ev')))
          const aperture = Number(data.get('aperture'))
          const seconds = Number(data.get('shutter'))
          const iso = Number(data.get('iso'))
          onApply(Math.log2(aperture ** 2 / seconds * 100 / iso))
        }}
      >
        <div className={source === 'ev' ? styles.referenceFields : modal.form}>
          <label className={modal.field}>
            {t.source}
            <select className={modal.selectInput} value={source} onChange={e => setSource(e.target.value)}>
              <option value="ev">{initialEV === null ? t.known : calibrated ? t.logReference : t.logCamera}</option>
              <option value="camera">{t.metered}</option>
            </select>
          </label>
          {source === 'ev' ? (
            <label className={modal.field}>
              {t.referenceEV}
              <input
                className={modal.input}
                autoFocus
                required
                type="number"
                step="0.1"
                name="ev"
                value={ev}
                onChange={event => setEV(event.target.value)}
                min="-10"
                max="25"
                placeholder={t.example}
              />
            </label>
          ) : (
            <>
              <label className={modal.field}>
                {t.referenceAperture}
                <select className={modal.selectInput} name="aperture" required defaultValue="">
                  <option value="" disabled>{t.chooseAperture}</option>
                  {F_STOP_VALUES.map(f => <option key={f} value={f}>{formatAperture(f)}</option>)}
                </select>
              </label>
              <label className={modal.field}>
                {t.referenceShutter}
                <select className={modal.selectInput} name="shutter" required defaultValue="">
                  <option value="" disabled>{t.chooseShutter}</option>
                  {SHUTTER_VALUES.map(seconds => <option key={seconds} value={seconds}>{formatShutter(seconds)}</option>)}
                </select>
              </label>
              <label className={modal.field}>
                {t.referenceISO}
                <select className={modal.selectInput} name="iso" required defaultValue="">
                  <option value="" disabled>{t.chooseISO}</option>
                  {ISO_VALUES.map(iso => <option key={iso}>{iso}</option>)}
                </select>
              </label>
            </>
          )}

        </div>
        <footer className={modal.actions}>
          {calibrated && (
            <button className={modal.action} type="button" onClick={() => onApply(null)}>
              {t.reset}
            </button>
          )}
          <button className={modal.action} type="button" onClick={onClose}>{t.cancel}</button>
          <button className={modal.primary} type="submit">{setup ? t.applyPairs : t.apply}</button>
        </footer>
      </form>
      <p className={modal.hint}>{t.referenceHint}</p>
    </>
  )
}
