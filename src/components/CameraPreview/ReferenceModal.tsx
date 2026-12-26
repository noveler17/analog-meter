import { useLocale } from '../../i18n/context'
import { useState } from 'react'
import { F_STOP_VALUES, ISO_VALUES, SHUTTER_VALUES } from '../../tokens'
import { formatAperture, formatShutter } from '../../lib/exposure-engine'
import { Modal } from '../Modal'
import modal from '../Modal.module.css'

interface ReferenceModalProps {
  calibrated: boolean
  onApply: (reference: number | null) => void
  onClose: () => void
}

export function ReferenceModal({ calibrated, onApply, onClose }: ReferenceModalProps) {
  const { t } = useLocale()
  const [source, setSource] = useState('ev')
  return (
    <Modal title={t.referenceTitle} onClose={onClose}>
      <form
        className={modal.form}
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
        <div className={modal.body}>
          <label className={modal.field}>
            {t.source}
            <select className={modal.selectInput} value={source} onChange={e => setSource(e.target.value)}>
              <option value="ev">{t.known}</option>
              <option value="camera">{t.metered}</option>
            </select>
          </label>
          {source === 'ev' ? (
            <label className={modal.field}>
              {t.referenceEV}
              <input
                className={modal.input}
                required
                type="number"
                step="0.1"
                name="ev"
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
          <p className={modal.hint}>
            {t.referenceHint}
          </p>
        </div>
        <footer className={modal.actions}>
          {calibrated && (
            <button className={modal.action} type="button" onClick={() => onApply(null)}>
              {t.reset}
            </button>
          )}
          <button className={modal.action} type="button" onClick={onClose}>{t.cancel}</button>
          <button className={modal.primary} type="submit">{t.apply}</button>
        </footer>
      </form>
    </Modal>
  )
}
