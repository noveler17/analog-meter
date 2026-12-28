import { useCallback, useEffect, useRef, useState } from 'react'
import type { Capture } from '../i18n/log'
import { restoreGear, type Gear } from '../lib/gear'

export type Snapshot = Capture & { gear: Gear }
export type Choice = { hold: Gear['hold']; value: number | null; referenceEV?: number }
export type Entry = {
  id: number
  value: string
  detail: string
  capture?: Snapshot
  choice?: Choice
}

function restoreEntry(row: Entry): Entry {
  const c = row.capture
  if (!c) return row
  const valid = c.id === row.id && (c.ev === null || Number.isFinite(c.ev)) &&
    Number.isFinite(c.iso) && c.iso > 0 && (c.ei === undefined || (Number.isFinite(c.ei) && c.ei > 0)) &&
    c.area && typeof c.area === 'object' &&
    ('zone' in c.area ? Number.isInteger(c.area.zone) && c.area.zone >= 3 && c.area.zone <= 7 :
      Number.isFinite(c.area.ec) && (c.source === 'manual' ? c.ev !== null : Number.isFinite(c.area.mm))) && c.gear
  if (!valid) return { ...row, capture: undefined, choice: undefined }
  const choice = row.choice
  const usable = choice && (choice.hold === 'aperture' || choice.hold === 'shutter') &&
    (choice.value === null || Number.isFinite(choice.value)) &&
    (choice.referenceEV === undefined || Number.isFinite(choice.referenceEV))
  return { ...row, capture: { ...c, gear: restoreGear(c.gear) }, choice: usable ? choice : undefined }
}

function restore(key: string): Entry[] {
  const rows: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
  return Array.isArray(rows) ? rows.filter(row => Number.isFinite(row?.id) &&
    typeof row.value === 'string' && typeof row.detail === 'string').slice(0, 30).map(restoreEntry) : []
}

function load(key: string, fallback: Entry[] = []) {
  try {
    return { rows: restore(key), temporary: false }
  } catch {
    return { rows: fallback, temporary: true }
  }
}

export function useMeterLog(manual = false) {
  const key = manual ? 'analog-meter:manual-readings' : 'analog-meter:readings'
  const [log, setLog] = useState(() => load(key))
  const latest = useRef(log)
  // Keep the last tap visible while earlier choices wait for the cross-tab lock.
  // Only overlay existing rows so a clear in another tab always wins.
  const pending = useRef(new Map<number, Choice>())
  const publish = useCallback((next: typeof log) => {
    latest.current = next
    setLog(pending.current.size ? {
      ...next,
      rows: next.rows.map(row => {
        const choice = pending.current.get(row.id)
        return choice ? { ...row, choice } : row
      }),
    } : next)
  }, [])

  useEffect(() => {
    function sync(event: StorageEvent) {
      if ((event.key === key || event.key === null) && !latest.current.temporary) {
        publish(load(key, latest.current.rows))
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key, publish])

  const edit = useCallback((transform: (rows: Entry[]) => Entry[], done?: () => void, immediate = false) => {
    function write() {
      // A held reading may outlive a clear or eviction, including in another tab.
      const current = latest.current
      const log = current.temporary ? current : load(key, current.rows)
      const rows = transform(log.rows)
      let temporary = log.temporary
      if (!temporary) {
        try {
          localStorage.setItem(key, JSON.stringify(rows))
        } catch {
          temporary = true
        }
      }
      done?.()
      publish({ rows, temporary })
    }
    // Serialize read-modify-write across same-origin tabs where supported.
    // A page being discarded cannot wait for an asynchronous lock callback.
    if (!immediate && navigator.locks) void navigator.locks.request(key, write).catch(write)
    else write()
  }, [key, publish])

  const update = useCallback((entry?: Entry, replaceOnly = false, immediate = false) => edit(rows => {
    if (!entry) return []
    if (replaceOnly) return rows.map(row => row.id === entry.id ? entry : row)
    if (entry.capture?.source === 'manual' && rows[0]?.capture &&
        sameManualReading(rows[0].capture, entry.capture)) return rows
    return [entry, ...rows.filter(row => row.id !== entry.id)].slice(0, 30)
  }, undefined, immediate), [edit])

  const choose = useCallback((id: number, choice: Choice) => {
    pending.current.set(id, choice)
    publish(latest.current)
    edit(rows => rows.map(row => row.id === id ? { ...row, choice } : row), () => {
      if (pending.current.get(id) === choice) pending.current.delete(id)
    })
  }, [edit, publish])

  return { ...log, update, choose }
}

function sameManualReading(a: Snapshot, b: Snapshot) {
  const conditions = (c: Snapshot) => JSON.stringify([c.ev, c.iso, c.ei, c.area, c.gear, c.pair?.aperture, c.pair?.shutterSpeed])
  return conditions(a) === conditions(b)
}
