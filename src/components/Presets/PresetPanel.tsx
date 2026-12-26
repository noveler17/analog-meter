import { useState } from 'react'
import { formatAperture, formatShutter } from '../../lib/exposure-engine'
import { MAX_PRESETS, nextPresetName } from '../../state/presets'
import { useAppState } from '../../state/context'
import { ZONE_ROMAN, type Preset } from '../../types'
import { Modal } from '../Modal'
import modal from '../Modal.module.css'
import styles from './PresetPanel.module.css'

interface PresetPanelProps {
  mode: 'save' | 'load'
  onLoad: (id: string) => void
  onClose: () => void
}

type Settings = Pick<Preset, 'gear' | 'iso' | 'ec' | 'focalLength35mm' | 'priorityF' | 'prioritySS' | 'zoneSysEnabled' | 'selectedZone'>

function Summary({ settings }: { settings: Settings }) {
  const { gear, iso, ec, focalLength35mm, priorityF, prioritySS } = settings
  const priorities = [
    priorityF?.map(formatAperture).join(' to '),
    prioritySS?.map(formatShutter).join(' to '),
  ].filter(Boolean)
  return (
    <span className={styles.slotMeta}>
      ISO {iso}, EC {ec >= 0 ? '+' : ''}{ec.toFixed(1)}, {Math.round(focalLength35mm)}mm
      {settings.zoneSysEnabled !== undefined && (
        <span>
          {settings.zoneSysEnabled ? 'Spot' : 'Average'}
          {settings.selectedZone !== undefined && (settings.zoneSysEnabled
            ? ', Zone ' + ZONE_ROMAN[settings.selectedZone]
            : ', saved Zone ' + ZONE_ROMAN[settings.selectedZone])}
          {settings.zoneSysEnabled && ', EC paused'}
        </span>
      )}
      {gear && <span>
        <span>{formatAperture(gear.wide)} to {formatAperture(gear.narrow)}</span>
        <span>{formatShutter(gear.fastest)} to {formatShutter(gear.slowest)}</span>
        Hold {gear.hold}, {gear.divisions === 1 ? '1' : '1/' + gear.divisions} stop{gear.nd ? ', ND ' + gear.nd : ''}
        {gear.bulb && gear.hold === 'aperture' ? ', Bulb' : ''}{gear.latitude ? ', film ' + gear.latitude + ' EV' : ''}
      </span>}
      {priorities.length > 0 && <span>Priority {priorities.join(', ')}</span>}
    </span>
  )
}

export function PresetPanel({ mode, onLoad, onClose }: PresetPanelProps) {
  const state = useAppState()
  const { presets } = state
  const [name, setName] = useState(() => nextPresetName(presets))
  const [temporary, setTemporary] = useState(false)
  const replacing = presets.length >= MAX_PRESETS ? presets[0] : null

  return (
    <Modal title={mode === 'save' ? 'SAVE PRESET' : `LOAD PRESET (${presets.length})`} onClose={onClose}>
      {temporary && (
        <p role="alert">Storage unavailable. This change lasts only until you reload.</p>
      )}
      {mode === 'save' ? (
        !temporary && (
          <form
            className={modal.form}
            onSubmit={(event) => {
              event.preventDefault()
              if (state.savePreset(name.trim() || nextPresetName(presets))) onClose()
              else setTemporary(true)
            }}
          >
            <div className={modal.body}>
              <label className={modal.field}>
                Preset name
                <input
                  className={modal.input}
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={32}
                />
              </label>
              {replacing && <strong>Replace oldest preset “{replacing.name}”?</strong>}
              <Summary settings={state} />
              <p className={modal.hint}>Excludes readings, phone lens settings and reference offsets.</p>
            </div>
            <footer className={modal.actions}>
              <button className={modal.primary} type="submit">
                {replacing ? 'Replace' : 'Save'}
              </button>
            </footer>
          </form>
        )
      ) : (
        <ul className={styles.slotList}>
          {presets.length === 0 && <li className={styles.slotEmpty}>No presets saved.</li>}
          {presets.slice().reverse().map((p) => (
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
                <Summary settings={p} />
              </button>
              <button
                type="button"
                className={styles.slotDelete}
                onClick={() => {
                  if (window.confirm('Delete ' + p.name + '?')) setTemporary(!state.deletePreset(p.id))
                }}
                aria-label={`Delete preset ${p.name}`}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
