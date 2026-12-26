import { useState } from 'react'
import { useAppState } from '../state/context'
import { savedCapture, savedExposure } from '../lib/saved-exposure'
import { SavedExposure } from './SavedExposure'
import list from './MeterLog.module.css'
import { displayEntry } from '../i18n/log'
import { useLocale } from '../i18n/context'
import type { useMeterLog } from '../state/useMeterLog'
import { Modal } from './Modal'
import styles from './Modal.module.css'

export function MeterLog({ log, close, open }: {
  log: ReturnType<typeof useMeterLog>
  close?: () => void
  open?: (id: number) => void
}) {
  const { t, language } = useLocale()
  const { gear } = useAppState()
  const [selected, setSelected] = useState<number>()
  const entry = log.rows.find(row => row.id === selected)
  const snapshot = entry && savedCapture(entry, gear)
  const content = entry && snapshot ? (
    <div className={styles.body}>
      <SavedExposure entry={entry} capture={snapshot} choose={log.choose} back={() => setSelected(undefined)} />
    </div>
  ) : (
    <>
      <p className={styles.hint}>
        {log.temporary ? t.temporaryLog : t.logHint}
      </p>
      {log.rows.length ? (
        <>
          <ol className={styles.body} style={{ padding: 0, listStyle: 'none', margin: 0 }}>
            {log.rows.map(row => {
              const capture = savedCapture(row, gear)
              const active = capture && row.choice && savedExposure(row, capture)?.active
              const needsReference = capture?.ev === null && row.choice?.referenceEV == null
              return <li key={row.id} className={list.row}>
                <small>{new Date(row.id).toLocaleString(language)}</small>
                <div><strong>{displayEntry(t, row.value)}</strong></div>
                <div>{displayEntry(t, row.detail, active ? capture?.pair : null)}</div>
                {active && <strong>{t.selectedPair}&emsp;{active.apertureLabel}&emsp;{active.shutterLabel}</strong>}
                {capture && <button data-optional={needsReference} onClick={() => (open ?? setSelected)(row.id)}>
                  {needsReference ? t.enterReference : t.viewPairs}
                  <span aria-hidden="true">›</span>
                </button>}
              </li>
            })}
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
