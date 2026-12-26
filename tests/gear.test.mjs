import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreGear, standardGear } from '../src/lib/gear.ts'
import { generateCombos, activePair } from '../src/lib/exposure-engine.ts'

test('gear limits and real half / full stop markings', () => {
  const gear = restoreGear({ divisions: 1, wide: 4, narrow: 11, fastest: 1/125 })
  assert.deepEqual(generateCombos(12, gear).map(p=>p.aperture), [5.6, 8, 11])
  assert.ok(generateCombos(12, restoreGear({ divisions: 2 })).some(p=>p.aperture === 6.7))
  assert.deepEqual(restoreGear({ divisions: 0, nd: -1, wide: 1000 }), standardGear)
})
test('shutter selection holds time across exposure changes', () => {
  const gear = restoreGear({ hold: 'shutter' })
  for (const [ev, f] of [[12, 8], [13, 11], [14, 16]]) {
    const pairs = generateCombos(ev, gear)
    assert.equal(activePair(pairs, 1/60, gear.hold).aperture, f)
    assert.equal(new Set(pairs.map(p=>p.shutterSpeed)).size, pairs.length)
  }
})
test('only explicit bulb mode extends the mechanical range', () => {
  assert.equal(generateCombos(-6).length, 0)
  const pairs = generateCombos(-6, restoreGear({ bulb: true }))
  assert.equal(pairs.find(p=>p.aperture === 2).shutterSpeed, 256)
})
