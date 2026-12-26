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
  ei?: number
  nd: number
  area: { zone: ZoneIndex } | { mm: number; ec: number; portrait?: boolean }
  stops: number
  ev: number | null
  source: ReadingSource
  pair: ComboPair | null
}

const spotPrefix = 'Spot → Zone'

export function logEntry({ id, iso, ei, nd, area, stops, ev, source, pair }: Capture) {
  const mode = 'zone' in area ? spotPrefix + ' ' + ZONE_ROMAN[area.zone] : area.mm + ' mm, EC ' + area.ec
  const label = ev === null ? formatRelativeLight(stops, tokens.relativeUnit) : '≈ ' + ev.toFixed(1) + ' EV₁₀₀'
  const settings = pair ? pair.apertureLabel + ', ' + pair.shutterLabel : ev === null ? tokens.logRelative : tokens.logRange
  const method = source === 'photo' ? tokens.logPhoto : source === 'camera' ? tokens.logCamera : source === 'reference' ? tokens.logReference : ''
  const format = 'mm' in area && area.portrait !== undefined ? (area.portrait ? '2:3' : '3:2') : null
  return { id, value: label + ', ISO ' + iso + (ei ? ', EI ' + ei : ''), detail: [method, mode, nd ? `ND ${nd}` : null, settings, format].filter(Boolean).join(', ') }
}

export function displayEntry(t: Messages, text: string, initial?: ComboPair | null) {
  if (initial) {
    const pair = initial.apertureLabel + ', ' + initial.shutterLabel
    text = text.replace(pair, t.initialPair + ' ' + pair)
  }
  const normalized = text
    .replace(/ \u00b7 /g, ', ')
    .replace(/\bND (\d+)(?=,|$)/, 'ND $1 EV')
    .replace(spotPrefix, t.spot + ' → ' + t.zone)
  return (Object.keys(tokens) as (keyof typeof tokens)[]).reduce(
    (result, key) => result.replace(tokens[key], t[key]), normalized)
}
