import test from 'node:test'
import assert from 'node:assert/strict'
import {
  exposureEV,
  averageLuminance,
  estimateEV100,
  generateCombos,
  formatShutter,
  snapShutter,
  applyHighlight,
  sortByPriority,
} from '../src/lib/exposure-engine.ts'
import { sampleRect } from '../src/lib/geometry.ts'
import { SHUTTER_VALUES } from '../src/tokens.ts'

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
  assert.equal(estimateEV100(0.25) - estimateEV100(0.125), 1)
})
test('cover crop and zoom exclude invisible edges in both orientations', () => {
  assert.deepEqual(sampleRect(1600, 900, 300, 300, 2), { x: 575, y: 225, width: 450, height: 450 })
  assert.deepEqual(sampleRect(900, 1600, 300, 300, 1), { x: 0, y: 350, width: 900, height: 900 })
})
test('spot at edge stays inside the visible frame regardless of frame dial', () => {
  assert.deepEqual(sampleRect(1600, 900, 300, 300, 4, { x: 1, y: 0 }), {
    x: 1227.5,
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
