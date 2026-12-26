import { useState } from 'react'

const key = 'analog-meter:readings'
type Entry = { id: number; value: string; detail: string }

function restore(): Entry[] {
  const rows: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
  return Array.isArray(rows) ? rows.filter(row => Number.isFinite(row?.id) &&
    typeof row.value === 'string' && typeof row.detail === 'string').slice(0, 30) : []
}

export function useMeterLog() {
  const [log, setLog] = useState(() => {
    try {
      return { rows: restore(), temporary: false }
    } catch {
      return { rows: [] as Entry[], temporary: true }
    }
  })
  function update(entry?: Entry) {
    const rows = entry ? [entry, ...log.rows.filter(row => row.id !== entry.id)].slice(0, 30) : []
    let temporary = log.temporary
    if (!temporary) {
      try {
        localStorage.setItem(key, JSON.stringify(rows))
      } catch {
        temporary = true
      }
    }
    setLog({ rows, temporary })
  }
  return { ...log, update }
}
