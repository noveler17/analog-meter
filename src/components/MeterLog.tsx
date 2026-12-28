import { useLayoutEffect, useRef, useState, type MutableRefObject } from 'react'
import { useAppState } from '../state/context'
import { savedCapture, savedExposure } from '../lib/saved-exposure'
import { SavedExposure } from './SavedExposure'
import list from './MeterLog.module.css'
import { readingSummary } from '../i18n/log'
import { useLocale } from '../i18n/context'
import type { useMeterLog } from '../state/useMeterLog'
import { Modal } from './Modal'
import styles from './Modal.module.css'

export function MeterLog({ log, close, open, restore }: {
  log: ReturnType<typeof useMeterLog>
  restore?: MutableRefObject<number | undefined>
  close?: () => void
  open?: (id: number) => void
}) {
  const { t, language } = useLocale()
  const { gear } = useAppState()
  const [selected, setSelected] = useState<number>()
  const entry = log.rows.find(row => row.id === selected)
  const snapshot = entry && savedCapture(entry, gear)
  const localReturn = useRef<number | undefined>(undefined)
  const returnId = restore ?? localReturn
  const rows = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    if (returnId.current === undefined || !rows.current) return
    const target = rows.current.querySelector<HTMLButtonElement>(`button[data-id="${returnId.current}"]`)
    returnId.current = undefined
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [returnId, selected])
  const year = new Date().getFullYear()
  const content = entry && snapshot ? (
    <div className={styles.body}>
      <SavedExposure entry={entry} capture={snapshot} choose={log.choose} back={() => { localReturn.current = entry.id; setSelected(undefined) }} />
    </div>
  ) : (
    <>
      {log.temporary && <p role="status" className={styles.hint}>{t.temporaryLog}</p>}
      {log.rows.length ? (
        <>
          <ol ref={rows} className={close ? styles.body : undefined} style={{ padding: 0, listStyle: 'none', margin: 0, gap: 0 }}>
            {log.rows.map(row => {
              const capture = savedCapture(row, gear)
              const pair = capture && row.choice ? savedExposure(row, capture)?.active : capture?.pair
              const needsReference = capture?.ev === null && row.choice?.referenceEV == null
              const { value, detail } = readingSummary(t, row)
              const title = pair ? pair.apertureLabel + '  ' + pair.shutterLabel :
                needsReference ? t.logRelative : row.capture ? t.noPair : ''
              const taken = new Date(row.id)
              const date = taken.toLocaleString(language, {
                year: taken.getFullYear() === year ? undefined : 'numeric',
                month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
              })
              const summary = <>
                <span className={list.head}>
                  {title && <strong>{title}</strong>}
                  <time>{date}</time>
                </span>
                <span>{value}</span>
                <small>{detail}</small>
              </>
              return <li key={row.id} className={list.row}>
                {capture ? <button type="button" data-id={row.id}
                  aria-label={[title, date, value, detail, needsReference ? t.enterReference : t.viewPairs].filter(Boolean).join(', ')}
                  onClick={() => (open ?? setSelected)(row.id)}>
                  {summary}
                </button> : <div>{summary}</div>}
              </li>
            })}
          </ol>
          <footer className={list.manage}>
            {!log.temporary && <small>{t.logHint}</small>}
            <button className={styles.action} onClick={() => {
              if (window.confirm(t.clearConfirm)) log.update()
            }}>{t.clearLog}</button>
          </footer>
        </>
      ) : <p>{t.emptyLog}</p>}
    </>
  )
  return close ? <Modal title={t.meterLog} onClose={close}>{content}</Modal> :
    content
}
