import { restoreGear, scales, type Gear } from '../lib/gear.ts'
import { snapEC, snapISO } from '../lib/exposure-engine.ts'
import { F_STOP_VALUES, SHUTTER_VALUES, FOCAL_ZOOM_MAX } from '../tokens.ts'
import type { Preset } from '../types'

export const MAX_PRESETS = 10

function range(value: unknown, stops: readonly number[]): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(v => stops.includes(v))) return null
  return [Math.min(...value), Math.max(...value)]
}

export function priorities(f: unknown, ss: unknown, gear?: Gear) {
  // Earlier presets always used third-stop endpoints regardless of gear.
  const { apertures, times } = scales(gear?.divisions ?? 3)
  return { f: range(f, [...F_STOP_VALUES, ...apertures]), ss: range(ss, [...SHUTTER_VALUES, ...times]) }
}

// Convert legacy zoom values before displaying the list, so loading it uses the same mm.
export function restorePresets(data: unknown, mainMm: number): Preset[] {
  if (!Array.isArray(data)) return []
  const presets = new Map<string, Preset>()
  for (const p of data) {
    if (!p || typeof p.id !== 'string' || !p.id || typeof p.name !== 'string' ||
        !Number.isFinite(p.iso) || p.iso <= 0 || !Number.isFinite(p.ec)) continue

    const gear = p.gear ? restoreGear(p.gear) : undefined
    const { f, ss } = priorities(p.priorityF, p.prioritySS, gear)
    const mm = Number.isFinite(p.focalLength35mm) && p.focalLength35mm > 0
      ? p.focalLength35mm
      : Number.isFinite(p.focalZoom) ? p.focalZoom * mainMm : mainMm
    presets.set(p.id, {
      id: p.id,
      ...(gear ? { gear } : {}),
      ...(typeof p.zoneSysEnabled === 'boolean' ? { zoneSysEnabled: p.zoneSysEnabled } : {}),
      ...(Number.isInteger(p.selectedZone) && p.selectedZone >= 3 && p.selectedZone <= 7
        ? { selectedZone: p.selectedZone } : {}),
      name: p.name.trim() || 'Untitled',
      iso: snapISO(p.iso),
      ec: snapEC(p.ec),
      focalLength35mm: Math.max(mainMm, Math.min(Math.round(mm), mainMm * FOCAL_ZOOM_MAX)),
      priorityF: f,
      prioritySS: ss,
      savedAt: Number.isFinite(p.savedAt) ? p.savedAt : 0,
    })
  }
  return [...presets.values()].sort((a, b) => a.savedAt - b.savedAt).slice(-MAX_PRESETS)
}

export function nextPresetName(presets: Preset[]) {
  let n = 1
  while (presets.some(p => p.name === 'Preset ' + n)) n++
  return 'Preset ' + n
}
