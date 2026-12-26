import { F_STOP_VALUES, SHUTTER_VALUES } from '../tokens.ts'

export type Gear = {
  divisions: 1 | 2 | 3
  hold: 'aperture' | 'shutter'
  wide: number
  narrow: number
  fastest: number
  slowest: number
  nd: number
  latitude: number
  bulb: boolean
}

export const standardGear: Gear = {
  divisions: 3, hold: 'aperture', wide: 1.2, narrow: 22,
  fastest: 1 / 8000, slowest: 30, nd: 0, latitude: 0, bulb: false,
}

const halfF = [1.2, 1.4, 1.7, 2, 2.4, 2.8, 3.4, 4, 4.8, 5.6, 6.7, 8, 9.5, 11, 13, 16, 19, 22]
const halfT = [30, 20, 15, 10, 8, 6, 4, 3, 2, 1.5, 1, 0.7, 0.5, 1/3, 1/4, 1/6, 1/8,
  1/10, 1/15, 1/20, 1/30, 1/45, 1/60, 1/90, 1/125, 1/180, 1/250, 1/350, 1/500,
  1/750, 1/1000, 1/1500, 1/2000, 1/3000, 1/4000, 1/6000, 1/8000]

export function scales(divisions: number) {
  if (divisions === 1) return {
    apertures: halfF.filter((_, i) => i % 2 === 1),
    times: halfT.filter((_, i) => i % 2 === 0),
  }
  return divisions === 2 ? { apertures: halfF, times: halfT }
    : { apertures: F_STOP_VALUES, times: SHUTTER_VALUES }
}

export function restoreGear(value: unknown): Gear {
  const v = (value ?? {}) as Partial<Gear>
  const divisions = v.divisions === 1 || v.divisions === 2 ? v.divisions : 3
  const { apertures, times } = scales(divisions)
  const stop = (list: readonly number[], n: number | undefined, index: number) =>
    n && list.includes(n) ? n : list[index]
  const a = stop(apertures, v.wide, 0)
  const b = stop(apertures, v.narrow, apertures.length - 1)
  const t = stop(times, v.fastest, times.length - 1)
  const u = stop(times, v.slowest, 0)
  const stops = (n?: number) => n && Number.isInteger(n) && n > 0 && n <= 20 ? n : 0
  return {
    divisions, hold: v.hold === 'shutter' ? 'shutter' : 'aperture',
    wide: Math.min(a, b), narrow: Math.max(a, b),
    fastest: Math.min(t, u), slowest: Math.max(t, u),
    nd: stops(v.nd), latitude: stops(v.latitude), bulb: v.bulb === true,
  }
}
