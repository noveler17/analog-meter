import { restoreRating } from '../lib/film.ts'
import { restoreGear, scales, standardGear, type Gear } from '../lib/gear.ts'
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

    const iso = snapISO(p.iso)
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
      iso,
      ...restoreRating(iso, p.expiry, p.manualEI),
      ec: snapEC(p.ec),
      focalLength35mm: Math.max(mainMm, Math.min(Math.round(mm), mainMm * FOCAL_ZOOM_MAX)),
      priorityF: f,
      prioritySS: ss,
      savedAt: Number.isFinite(p.savedAt) ? p.savedAt : 0,
    })
  }
  return [...presets.values()].sort((a, b) => a.savedAt - b.savedAt).slice(-MAX_PRESETS)
}

export function nextPresetName(presets: Preset[], prefix = 'Preset') {
  let n = 1
  while (presets.some(p => p.name === prefix + ' ' + n)) n++
  return prefix + ' ' + n
}

export function sameRange(a: [number, number] | null, b: [number, number] | null) {
  return a?.[0] === b?.[0] && a?.[1] === b?.[1]
}

export function sameGear(a: Gear, b: Gear) {
  return (Object.keys(standardGear) as (keyof Gear)[]).every(key => a[key] === b[key])
}

type ShootingSettings = Pick<Preset, 'manualEI' | 'expiry' | 'iso' | 'ec' | 'focalLength35mm' | 'priorityF' | 'prioritySS' |
  'zoneSysEnabled' | 'selectedZone'> & { gear: Gear }

export function presetLabel(preset: Preset | undefined, state: ShootingSettings, edited = '(edited)') {
  if (!preset) return undefined
  const current = preset.iso === state.iso && preset.manualEI === state.manualEI && preset.expiry === state.expiry && preset.ec === state.ec &&
    preset.focalLength35mm === state.focalLength35mm &&
    (preset.zoneSysEnabled === undefined || preset.zoneSysEnabled === state.zoneSysEnabled) &&
    (preset.selectedZone === undefined || preset.selectedZone === state.selectedZone) &&
    sameRange(preset.priorityF, state.priorityF) && sameRange(preset.prioritySS, state.prioritySS) &&
    sameGear(preset.gear ?? standardGear, state.gear)
  return current ? preset.name : preset.name + ' ' + edited
}
