import { useState } from 'react'
import type { Preset } from '../../types'
import { Modal } from '../Modal'
import modal from '../Modal.module.css'
import styles from './PresetPanel.module.css'

interface PresetPanelProps {
  mode: 'save' | 'load'
  presets: Preset[]
  onSave: (name: string) => void
  onLoad: (id: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export function PresetPanel({ mode, presets, onSave, onLoad, onDelete, onClose }: PresetPanelProps) {
  const [name, setName] = useState(`Preset ${presets.length + 1}`)
  return (
    <Modal title={mode === 'save' ? 'SAVE PRESET' : 'LOAD PRESET'} onClose={onClose}>
      {mode === 'save' ? (
        <form className={modal.form} onSubmit={(event) => {
          event.preventDefault()
          onSave(name.trim())
          onClose()
        }}>
          <div className={modal.body}>
            <label className={modal.field}>
              Preset name
              <input
                className={modal.input}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Preset name"
                maxLength={32}
              />
            </label>
            {presets.length >= 10 && <strong>Saving will replace your oldest preset.</strong>}
          </div>
          <footer className={modal.actions}>
            <button className={modal.primary} type="submit">{presets.length >= 10 ? 'Replace' : 'Save'}</button>
          </footer>
        </form>
      ) : (
        <ul className={styles.slotList}>
          {presets.length === 0 ? (
            <li className={styles.slotEmpty}>No presets saved.</li>
          ) : (
            presets
              .slice()
              .sort((a, b) => b.savedAt - a.savedAt)
              .map((p) => (
                <li key={p.id} className={styles.slot}>
                  <button
                    type="button"
                    className={styles.slotLoad}
                    onClick={() => {
                      onLoad(p.id)
                      onClose()
                    }}
                  >
                    <span className={styles.slotName}>{p.name}</span>
                    <span className={styles.slotMeta}>
                      ISO {p.iso} · EC {p.ec >= 0 ? '+' : ''}
                      {p.ec.toFixed(1)} · {Math.round(p.focalLength35mm)}mm
                    </span>
                  </button>
                  <button
                    type="button"
                    className={styles.slotDelete}
                    onClick={() => {
                      if (window.confirm('Delete ' + p.name + '?')) onDelete(p.id)
                    }}
                    aria-label={`Delete preset ${p.name}`}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
                    </svg>
                  </button>
                </li>
              ))
          )}
        </ul>
      )}
    </Modal>
  )
}
