import { displayEntry } from '../i18n/log'
import { useLocale } from '../i18n/context'
import type { useMeterLog } from '../state/useMeterLog'
import { Modal } from './Modal'
import styles from './Modal.module.css'

export function MeterLog({ log, close }: { log: ReturnType<typeof useMeterLog>; close?: () => void }) {
  const { t, language } = useLocale()
  const content = (
    <>
      <p className={styles.hint}>
        {log.temporary ? t.temporaryLog : t.logHint}
      </p>
      {log.rows.length ? (
        <>
          <ol className={styles.body} style={{ padding: 0, listStyle: 'none', margin: 0 }}>
            {log.rows.map(row => (
              <li key={row.id}>
                <small>{new Date(row.id).toLocaleString(language)}</small>
                <div><strong>{displayEntry(t, row.value)}</strong></div>
                <div>{displayEntry(t, row.detail)}</div>
              </li>
            ))}
          </ol>
          <footer className={styles.actions}>
            <button className={styles.action} onClick={() => {
              if (window.confirm(t.clearConfirm)) log.update()
            }}>{t.clearLog}</button>
          </footer>
        </>
      ) : <p>{t.emptyLog}</p>}
    </>
  )
  return close ? <Modal title={t.meterLog} onClose={close}>{content}</Modal> :
    <><h2>{t.meterLog}</h2>{content}</>
}
