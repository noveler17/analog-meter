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
  const [source, setSource] = useState('ev')
  return (
    <Modal title="REFERENCE EV" onClose={onClose}>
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
            Reference source
            <select className={modal.input} value={source} onChange={e => setSource(e.target.value)}>
              <option value="ev">Known EV at ISO 100</option>
              <option value="camera">Metered camera settings</option>
            </select>
          </label>
          {source === 'ev' ? (
            <label className={modal.field}>
              Reference EV at ISO 100
              <input
                className={modal.input}
                required
                type="number"
                step="0.1"
                name="ev"
                min="-10"
                max="25"
                placeholder="e.g. 12.3"
              />
            </label>
          ) : (
            <>
              <label className={modal.field}>
                Reference aperture
                <select className={modal.input} name="aperture" required defaultValue="">
                  <option value="" disabled>Choose aperture</option>
                  {F_STOP_VALUES.map(f => <option key={f} value={f}>{formatAperture(f)}</option>)}
                </select>
              </label>
              <label className={modal.field}>
                Reference shutter
                <select className={modal.input} name="shutter" required defaultValue="">
                  <option value="" disabled>Choose shutter speed</option>
                  {SHUTTER_VALUES.map(t => <option key={t} value={t}>{formatShutter(t)}</option>)}
                </select>
              </label>
              <label className={modal.field}>
                Reference ISO
                <select className={modal.input} name="iso" required defaultValue="">
                  <option value="" disabled>Choose ISO</option>
                  {ISO_VALUES.map(iso => <option key={iso}>{iso}</option>)}
                </select>
              </label>
            </>
          )}
          <p className={modal.hint}>
            Meter the same area and light without filters or compensation. Closing the camera clears the offset.
          </p>
        </div>
        <footer className={modal.actions}>
          {calibrated && (
            <button className={modal.action} type="button" onClick={() => onApply(null)}>
              Reset
            </button>
          )}
          <button className={modal.action} type="button" onClick={onClose}>Cancel</button>
          <button className={modal.primary} type="submit">Apply</button>
        </footer>
      </form>
    </Modal>
  )
}
