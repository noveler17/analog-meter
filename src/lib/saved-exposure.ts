import type { Entry, Snapshot } from '../state/useMeterLog'
import type { Gear } from './gear.ts'
import { ZONE_ROMAN, type ZoneIndex } from '../types.ts'
import { activePair, applyHighlight, exposureEV, generateCombos } from './exposure-engine.ts'

export type SavedConditions = Pick<Snapshot, 'iso' | 'expiry' | 'ei' | 'area' | 'gear' | 'ev' | 'pair'>

// Older records contain only the English display tokens. Recover only known formats.
// The original lens and shutter limits are unavailable, so label the fallback in the UI.
export function savedCapture(row: Entry, equipment: Gear): SavedConditions | undefined {
  if (row.capture) return row.capture
  const match = row.value.match(/^(?:≈?\s*(-?\d+(?:\.\d+)?) EV(?:₁₀₀)?|[+-]?\d+(?:\.\d+)? stops vs 18%)[, ·]+ISO (\d+)(?:, EI (\d+))?$/)
  if (!match || !Number(match[2])) return
  const average = row.detail.match(/(\d+) mm[, ·]+EC ([+-]?[\d.]+)/)
  const spot = row.detail.match(/Spot → Zone ([IVX]+)/)
  const zone = ([3, 4, 5, 6, 7] as ZoneIndex[]).find(z => ZONE_ROMAN[z] === spot?.[1])
  const area = zone ? { zone } : average ? { mm: Number(average[1]), ec: Number(average[2]) } : null
  if (!area || ('ec' in area && !Number.isFinite(area.ec))) return
  const nd = Number(row.detail.match(/ND (\d+)/)?.[1] ?? 0)
  return {
    iso: Number(match[2]), ei: Number(match[3]) || undefined, area,
    gear: { ...equipment, nd }, ev: match[1] === undefined ? null : Number(match[1]), pair: null,
  }
}

export function savedExposure(row: Entry, capture: SavedConditions) {
  const { area, iso, ei, pair } = capture
  const ev100 = capture.ev ?? row.choice?.referenceEV
  if (ev100 == null) return null
  const gear = { ...capture.gear, hold: row.choice?.hold ?? capture.gear.hold }
  const ev = exposureEV(ev100, ei ?? iso, 'ec' in area ? area.ec : 0, 'zone' in area ? area.zone : undefined) - gear.nd
  const pairs = applyHighlight(generateCombos(ev, gear), null, null)
  const requested = row.choice?.value ?? (gear.hold === 'shutter' ? pair?.shutterSpeed : pair?.aperture) ?? null
  const active = activePair(pairs, requested, gear.hold)
  const selection = active ? (gear.hold === 'shutter' ? active.shutterSpeed : active.aperture) : null
  return { ev, gear, pairs, selection, active }
}
