import { useCallback, useEffect, useRef, useState } from 'react'

const key = 'analog-meter:readings'
type Entry = { id: number; value: string; detail: string }

function restore(): Entry[] {
  const rows: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
  return Array.isArray(rows) ? rows.filter(row => Number.isFinite(row?.id) &&
    typeof row.value === 'string' && typeof row.detail === 'string').slice(0, 30) : []
}

function load(fallback: Entry[] = []) {
  try {
    return { rows: restore(), temporary: false }
  } catch {
    return { rows: fallback, temporary: true }
  }
}

export function useMeterLog() {
  const [log, setLog] = useState(() => load())
  const latest = useRef(log)
  const publish = useCallback((next: typeof log) => {
    latest.current = next
    setLog(next)
  }, [])

  useEffect(() => {
    function sync(event: StorageEvent) {
      if ((event.key === key || event.key === null) && !latest.current.temporary) {
        publish(load(latest.current.rows))
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [publish])

  const update = useCallback((entry?: Entry, replaceOnly = false) => {
    function write() {
      // A held reading may outlive a clear or eviction, including in another tab.
      const current = latest.current
      const log = current.temporary ? current : load(current.rows)
      let rows: Entry[] = []
      if (entry) {
        rows = replaceOnly
          ? log.rows.map(row => row.id === entry.id ? entry : row)
          : [entry, ...log.rows.filter(row => row.id !== entry.id)].slice(0, 30)
      }
      let temporary = log.temporary
      if (!temporary) {
        try {
          localStorage.setItem(key, JSON.stringify(rows))
        } catch {
          temporary = true
        }
      }
      publish({ rows, temporary })
    }
    // Serialize read-modify-write across same-origin tabs where supported.
    if (navigator.locks) void navigator.locks.request(key, write).catch(write)
    else write()
  }, [publish])

  return { ...log, update }
}
