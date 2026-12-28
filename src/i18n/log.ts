import type { Entry } from '../state/useMeterLog'
import type { Messages } from './en'
import { formatRelativeLight } from '../lib/exposure-engine.ts'
import type { ReadingSource } from '../lib/camera'
import { ZONE_ROMAN, type ZoneIndex, type ComboPair } from '../types.ts'

// Keep the persisted format readable by older installed PWAs. These tokens
// belong to the storage format and must stay stable when English copy changes.
const tokens = {
  relativeUnit: 'stops vs 18%',
  logCamera: 'Camera estimate',
  logPhoto: 'Photo EXIF',
  logReference: 'Reference estimate',
  logRelative: 'Relative only',
  logRange: 'Out of range',
}

export interface Capture {
  id: number
  iso: number
  expiry?: string
  ei?: number
  nd: number
  area: { zone: ZoneIndex } | { mm?: number; ec: number; portrait?: boolean }
  stops: number
  ev: number | null
  source: ReadingSource | 'manual'
  pair: ComboPair | null
}

const spotPrefix = 'Spot → Zone'

export function logEntry({ id, iso, ei, nd, area, stops, ev, source, pair }: Capture) {
  const mode = 'zone' in area ? spotPrefix + ' ' + ZONE_ROMAN[area.zone] :
    (area.mm ? area.mm + ' mm, ' : '') + 'EC ' + area.ec
  const label = ev === null ? formatRelativeLight(stops, tokens.relativeUnit) : (source === 'manual' ? '' : '≈ ') + ev.toFixed(1) + ' EV₁₀₀'
  const settings = pair ? pair.apertureLabel + ', ' + pair.shutterLabel : ev === null ? tokens.logRelative : tokens.logRange
  const method = source === 'photo' ? tokens.logPhoto : source === 'camera' ? tokens.logCamera : source === 'reference' ? tokens.logReference : ''
  const format = 'mm' in area && area.portrait !== undefined ? (area.portrait ? '2:3' : '3:2') : null
  return { id, value: label + ', ISO ' + iso + (ei ? ', EI ' + ei : ''), detail: [method, mode, nd ? `ND ${nd}` : null, settings, format].filter(Boolean).join(', ') }
}

export function displayEntry(t: Messages, text: string) {
  const normalized = text
    .replace(/ \u00b7 /g, ', ')
    .replace(/\bND (\d+)(?=,|$)/, 'ND $1 EV')
    .replace(spotPrefix, t.spot + ' → ' + t.zone)
  return (Object.keys(tokens) as (keyof typeof tokens)[]).reduce(
    (result, key) => result.replace(tokens[key], t[key]), normalized)
}

// The log is a shooting aid. Keep storage tokens and measurement provenance
// independent of the labels and order used to find a shot.
export function readingSummary(t: Messages, row: Entry) {
  const c = row.capture
  if (!c || (c.ev === null && !Number.isFinite(c.stops))) return { value: displayEntry(t, row.value), detail: displayEntry(t, row.detail) }
  const ev = c.ev ?? row.choice?.referenceEV
  const brightness = ev == null ? formatRelativeLight(c.stops, t.relativeUnit) : t.scene + ' ' + ev.toFixed(1) + ' EV₁₀₀'
  const { area } = c
  const mode = 'zone' in area ? t.spot + ' → ' + t.zone + ' ' + ZONE_ROMAN[area.zone] :
    [area.mm ? t.average : t.manual, area.mm ? area.mm + ' mm' : '', area.portrait === undefined ? '' : area.portrait ? '2:3' : '3:2',
      area.ec ? 'EC ' + (area.ec > 0 ? '+' : '') + area.ec : ''].filter(Boolean).join(' ')
  return {
    value: brightness + ', ISO ' + c.iso + (c.ei ? ', EI ' + c.ei : ''),
    detail: mode + (c.nd ? ', ND ' + c.nd + ' EV' : ''),
  }
}
