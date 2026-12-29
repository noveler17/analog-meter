import test from 'node:test'
import assert from 'node:assert/strict'
import {
  exposureEV,
  averageLuminance,
  previewStops,
  generateCombos,
  formatShutter,
  snapShutter,
  applyHighlight,
  sortByPriority,
} from '../src/lib/exposure-engine.ts'
import { sampleRect } from '../src/lib/geometry.ts'
import { SHUTTER_VALUES, ZONE_GRADIENT_STEPS } from '../src/tokens.ts'

test('EV 15 at ISO 100 gives f/16 and 1/125', () => {
  assert.equal(generateCombos(15).find((p) => p.aperture === 16).shutterLabel, '1/125')
})
test('ISO and EC move in opposite directions and use precise thirds', () => {
  assert.equal(exposureEV(10, 200, 1), 10)
  assert.equal(exposureEV(10, 100, 0.3), 10 - 1 / 3)
  assert.equal(exposureEV(10, 100, -0.7), 10 + 2 / 3)
})
test('zone replaces compensation in both directions', () => {
  assert.equal(exposureEV(12, 200, -1, 7), 11)
  assert.equal(exposureEV(12, 200, 2, 3), 15)
})
test('subsecond labels distinguish every shutter stop', () => {
  assert.equal(new Set(SHUTTER_VALUES.map(formatShutter)).size, SHUTTER_VALUES.length)
  assert.equal(formatShutter(0.8), '0.8"')
})
test('closest shutter uses logarithmic distance', () => {
  assert.equal(snapShutter(0.695), 0.8)
})
test('all generated pairs have the smallest available EV error', () => {
  for (let n = -15; n <= 69; n++) {
    const ev = n / 3
    for (const pair of generateCombos(ev)) {
      const error = (t) => Math.abs(Math.log2(pair.aperture ** 2 / t) - ev)
      assert.ok(error(pair.shutterSpeed) <= Math.min(...SHUTTER_VALUES.map(error)) + 1e-10)
    }
  }
  for (const ev of [-10, 25, NaN]) assert.deepEqual(generateCombos(ev), [])
})
test('honor overlapping priority ranges in either order', () => {
  const pairs = applyHighlight(generateCombos(15), [16, 8], [1 / 125, 1 / 250])
  assert.equal(sortByPriority(pairs)[0].aperture, 11)
})
test('linearize before averaging all pixels, including non-stride samples', () => {
  const gray = (n) => [n, n, n, 255]
  assert.ok(Math.abs(averageLuminance(Uint8ClampedArray.from(gray(128))) - 0.21586) < 1e-5)
  assert.equal(averageLuminance(Uint8ClampedArray.from([...gray(0), ...gray(255)])), 0.5)
  assert.equal(previewStops(0.25) - previewStops(0.125), 1)
})
test('35mm crops stay centered inside the source at each zoom', () => {
  assert.deepEqual(sampleRect(1200, 900, 1, undefined, 3 / 2), { x: 0, y: 50, width: 1200, height: 800 })
  assert.deepEqual(sampleRect(900, 1200, 2, undefined, 2 / 3), { x: 250, y: 300, width: 400, height: 600 })
  assert.deepEqual(sampleRect(1600, 900, 1, undefined, 3 / 2), { x: 125, y: 0, width: 1350, height: 900 })
})
test('zoom uses the full source frame in both orientations', () => {
  assert.deepEqual(sampleRect(1600, 900, 2), { x: 400, y: 225, width: 800, height: 450 })
  assert.deepEqual(sampleRect(900, 1600, 1), { x: 0, y: 0, width: 900, height: 1600 })
})
test('spot at edge stays inside the visible frame regardless of frame dial', () => {
  assert.deepEqual(sampleRect(1600, 900, 4, { x: 1, y: 0 }), {
    x: 1577.5,
    y: 0,
    width: 22.5,
    height: 22.5,
  })
})

test('nominal end stops remain available within half a third of a stop', () => {
  const shutter = (ev, aperture) => generateCombos(ev).find(p => p.aperture === aperture)?.shutterSpeed
  assert.equal(shutter(15, 2), 1 / 8000)
  assert.equal(shutter(21, 16), 1 / 8000)
  assert.equal(shutter(0, 5.6), 30)
  const fastestEV = Math.log2(2 ** 2 * 8000)
  const slowestEV = Math.log2(5.6 ** 2 / 30)
  assert.equal(shutter(fastestEV + 0.16, 2), 1 / 8000)
  assert.equal(shutter(fastestEV + 0.17, 2), undefined)
  assert.equal(shutter(slowestEV - 0.16, 5.6), 30)
  assert.equal(shutter(slowestEV - 0.17, 5.6), undefined)
})

test('expired negative estimates use calendar months, preserve box speed and cap at three stops', async () => {
  const { filmRating } = await import('../src/lib/film.ts')
  const now = new Date(2026, 11, 1)
  for (const expiry of [undefined, '2010-00', '2000-13', '2027-01', '2026-12', '2025-05']) {
    assert.deepEqual(filmRating(400, expiry, now), { ei: 400, stops: 0 })
  }
  assert.deepEqual(filmRating(400, '2025-04', now), { ei: 320, stops: 1 / 3 })
  assert.deepEqual(filmRating(400, '2016-12', now), { ei: 200, stops: 1 })
  assert.deepEqual(filmRating(400, '1900-01', now), { ei: 50, stops: 3 })
})

test('zone chips stay neutral and increase in brightness regardless of theme', () => {
  let previous = -1
  for (const hex of ZONE_GRADIENT_STEPS) {
    const [red, green, blue] = hex.slice(1).match(/../g).map(value => parseInt(value, 16))
    assert.equal(red, green)
    assert.equal(green, blue)
    assert(red > previous)
    previous = red
  }
})

test('film ratings restore only supported EI and never stack expiry and direct correction', async () => {
  const { restoreRating, meteringSpeed, exposureChange } = await import('../src/lib/film.ts')
  assert.deepEqual(restoreRating(400, undefined, 200), { manualEI: 200 })
  assert.deepEqual(restoreRating(400, '2016-12', 200), { expiry: '2016-12' })
  for (const speed of [400, 401, 0, '200', null, undefined]) {
    assert.deepEqual(restoreRating(400, undefined, speed), {})
  }
  assert.equal(meteringSpeed({ iso: 400, manualEI: 200 }), 200)
  assert.equal(exposureChange(400, 200, 1), 2)
  assert.equal(exposureChange(400, 800, 1), 0)
  assert.equal(exposureChange(400, 320, -0.3), 0)
})
