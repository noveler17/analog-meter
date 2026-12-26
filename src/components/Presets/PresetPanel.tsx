import { useState } from 'react'
import type { Preset } from '../../types'
import { Modal } from '../Modal'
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
      {mode === 'save' && presets.length >= 10 && <p>Saving will replace your oldest preset.</p>}
      {mode === 'save' ? (
        <form className={styles.namingRow} onSubmit={(event) => {
          event.preventDefault()
          onSave(name.trim())
          onClose()
        }}>
          <input
            className={styles.nameInput}
            type="text"
            aria-label="Preset name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Preset name"
            maxLength={32}
          />
          <button className={styles.actionBtn} type="submit">SAVE</button>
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
                    ✕
                  </button>
                </li>
              ))
          )}
        </ul>
      )}
    </Modal>
  )
}
