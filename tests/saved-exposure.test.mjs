import test from 'node:test'
import assert from 'node:assert/strict'
import { savedCapture, savedExposure } from '../src/lib/saved-exposure.ts'
import { standardGear } from '../src/lib/gear.ts'

const capture = {
  id: 5, ev: 12, iso: 400, ei: 200, gear: { ...standardGear, nd: 2, wide: 4, narrow: 11 },
  area: { mm: 50, ec: 1 }, pair: { aperture: 8, shutterSpeed: 1/15 },
}

test('history uses captured EI, compensation, ND and lens limits once', () => {
  const original = savedCapture({ capture }, standardGear)
  const result = savedExposure({}, original)
  assert.equal(result.ev, 10)
  assert.equal(result.active.aperture, 8)
  assert.equal(result.active.shutterSpeed, 1/15)
  assert(result.pairs.every(p => p.aperture >= 4 && p.aperture <= 11))
  const choice = { hold: 'shutter', value: 1/60 }
  const byTime = savedExposure({ choice }, original)
  assert.equal(byTime.active.aperture, 4)
  assert.equal(byTime.active.shutterSpeed, 1/60)
  assert.equal(capture.gear.hold, 'aperture')
})

test('history requires a reference for relative brightness and applies spot placement', () => {
  const relative = { ...capture, area: { zone: 3 }, ev: null }
  assert.equal(savedExposure({}, relative), null)
  const result = savedExposure({ choice: { referenceEV: 12, hold: 'aperture' } }, relative)
  assert.equal(result.ev, 13)
  assert.equal(relative.ev, null)
})

test('legacy records use recoverable terms and never invent a missing EV', () => {
  const detail = '24 mm, EC 0, ND 1, f/8, 1/60'
  const old = savedCapture({ id: 1, value: '≈ 12.0 EV₁₀₀, ISO 400, EI 200', detail }, standardGear)
  assert.equal(savedExposure({}, old).ev, 12)
  const relative = savedCapture({ id: 1, value: '0 stops vs 18%, ISO 100', detail }, standardGear)
  assert.equal(savedExposure({}, relative), null)
  assert.equal(savedExposure({ choice: { referenceEV: 10 } }, relative).ev, 9)
  assert.equal(savedCapture({ id: 1, value: '12 EV, ISO 100', detail: 'unknown' }, standardGear), undefined)
})
