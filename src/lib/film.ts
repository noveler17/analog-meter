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
