import { useCallback, useEffect, useRef, useState } from 'react'
import { logEntry } from '../i18n/log'
import type { useMeterLog, Snapshot } from './useMeterLog'

export function useManualHistory(capture: Omit<Snapshot, 'id'>, update: ReturnType<typeof useMeterLog>['update']) {
  const [dragging, setDragging] = useState(false)
  const pending = useRef<Snapshot>()
  const signature = JSON.stringify(capture)
  const previous = useRef(signature)
  const flush = useCallback((immediate = false) => {
    const shot = pending.current
    if (!shot) return
    pending.current = undefined
    update({ ...logEntry(shot), capture: shot }, false, immediate)
  }, [update])

  // Don't log a restored screen or a visit to another tab.
  useEffect(() => {
    if (signature === previous.current) return
    previous.current = signature
    pending.current = { ...capture, id: Date.now() }
  }, [signature, capture])
  useEffect(() => {
    if (!pending.current || dragging) return
    const timer = window.setTimeout(flush, 800)
    return () => clearTimeout(timer)
  }, [signature, flush, dragging])
  useEffect(() => {
    const leave = () => flush(true)
    const hide = () => { if (document.hidden) leave() }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
      flush()
    }
  }, [flush])
  return { flush, setDragging }
}
