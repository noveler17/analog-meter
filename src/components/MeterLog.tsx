import { useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useAppState } from '../state/context'
import { savedCapture, savedExposure } from '../lib/saved-exposure'
import list from './MeterLog.module.css'
import { readingSummary } from '../i18n/log'
import { useLocale } from '../i18n/context'
import type { useMeterLog } from '../state/useMeterLog'
import styles from './Modal.module.css'

export function MeterLog({ log, manual, open, restore }: {
  log: ReturnType<typeof useMeterLog>
  restore?: MutableRefObject<number | undefined>
  manual?: boolean
  open: (id: number) => void
}) {
  const { t, language } = useLocale()
  const { gear } = useAppState()
  const returnId = restore
  const rows = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    if (returnId?.current === undefined || !rows.current) return
    const target = rows.current.querySelector<HTMLButtonElement>(`button[data-id="${returnId.current}"]`)
    returnId.current = undefined
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [returnId])
  const year = new Date().getFullYear()
  return (
    <>
      {log.temporary && <p role="status" className={styles.hint}>{t.temporaryLog}</p>}
      {log.rows.length ? (
        <>
          <ol ref={rows} style={{ padding: 0, listStyle: 'none', margin: 0, gap: 0 }}>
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
                  onClick={() => open(row.id)}>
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
      ) : <p>{manual ? t.emptyManual : t.emptyLog}</p>}
    </>
  )
}
