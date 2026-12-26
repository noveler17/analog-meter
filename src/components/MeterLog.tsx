import type { useMeterLog } from '../state/useMeterLog'
import { Modal } from './Modal'
import styles from './Modal.module.css'

// Older entries stored the separators as part of the formatted text.
function displayEntry(text: string) {
  return text.replace(/ \u00b7 /g, ', ')
}

export function MeterLog({ log, close }: { log: ReturnType<typeof useMeterLog>; close: () => void }) {
  return (
    <Modal title="Meter log" onClose={close}>
      <p className={styles.hint}>
        {log.temporary ? 'Storage unavailable. Changes last until reload.' : 'Last 30 readings on this device. No images saved.'}
      </p>
      {log.rows.length ? (
        <>
          <ol className={styles.body} style={{ padding: 0, listStyle: 'none', margin: 0 }}>
            {log.rows.map(row => (
              <li key={row.id}>
                <small>{new Date(row.id).toLocaleString()}</small>
                <div><strong>{displayEntry(row.value)}</strong></div>
                <div>{displayEntry(row.detail)}</div>
              </li>
            ))}
          </ol>
          <footer className={styles.actions}>
            <button className={styles.action} onClick={() => {
              if (window.confirm('Clear meter log?')) log.update()
            }}>Clear log</button>
          </footer>
        </>
      ) : <p>Use Measure or tap a spot to record a reading.</p>}
    </Modal>
  )
}
