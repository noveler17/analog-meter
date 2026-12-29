import { ISO_VALUES } from '../tokens.ts'

// Opt-in estimate for room-temperature colour negatives only.
// Store the printed date, never a derived EI that could be corrected twice.
export function validExpiry(value: unknown): value is string {
  return typeof value === 'string' && /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(value)
}

export function filmRating(iso: number, expiry?: string, now = new Date()) {
  if (!validExpiry(expiry)) return { ei: iso, stops: 0 }
  const [year, month] = expiry.split('-').map(Number)
  const months = (now.getFullYear() - year) * 12 + now.getMonth() + 1 - month
  const stops = Math.max(0, Math.min(9, Math.round(months / 40))) / 3
  // Match the dial's nominal third stops, including 320 rather than 317.
  const index = ISO_VALUES.findIndex(value => value === iso)
  const ei = ISO_VALUES[index - Math.round(stops * 3)] ?? Math.round(iso / 2 ** stops)
  return { ei, stops }
}

export interface Film {
  iso: number
  expiry?: string
  manualEI?: number
}

// Only the source of the rating is persisted. Old rolls used expiry alone.
export function restoreRating(iso: number, expiry: unknown, manualEI: unknown): Omit<Film, 'iso'> {
  if (validExpiry(expiry)) return { expiry }
  if (manualEI !== iso && ISO_VALUES.some(value => value === manualEI)) {
    return { manualEI: Number(manualEI) }
  }
  return {}
}

export function meteringSpeed({ iso, expiry, manualEI }: Film) {
  return manualEI ?? filmRating(iso, expiry).ei
}

// The exposure engine uses the full EI. Round only the displayed difference.
export function exposureChange(iso: number, ei: number, ec: number) {
  return (Math.round(3 * Math.log2(iso / ei)) + Math.round(3 * ec)) / 3
}

export function signedStops(value: number) {
  return (value > 0 ? '+' : '−') + Number(Math.abs(value).toFixed(1))
}
