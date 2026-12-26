import { Modal } from '../Modal'
import modal from '../Modal.module.css'

interface ReferenceModalProps {
  calibrated: boolean
  onApply: (reference: number | null) => void
  onClose: () => void
}

export function ReferenceModal({ calibrated, onApply, onClose }: ReferenceModalProps) {
  return (
    <Modal title="REFERENCE EV" onClose={onClose}>
      <form
        className={modal.form}
        onSubmit={(event) => {
          event.preventDefault()
          onApply(Number(new FormData(event.currentTarget).get('ev')))
        }}
      >
        <div className={modal.body}>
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
          <p className={modal.hint}>
            Use a trusted meter for the same area and light. Recheck when lighting changes.
            The offset clears when the camera closes.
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
