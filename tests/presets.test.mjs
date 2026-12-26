import test from 'node:test'
import assert from 'node:assert/strict'
import { nextPresetName, restorePresets } from '../src/state/presets.ts'

const legacy = { id: 'old', name: 'Preset 1', iso: 150, ec: 2 / 3, focalZoom: 2, savedAt: 1 }

test('legacy zoom and intermediate dial values resolve before preview and load', () => {
  const [p] = restorePresets([legacy], 24)
  assert.deepEqual(p, {
    id: 'old', name: 'Preset 1', iso: 160, ec: 0.7, focalLength35mm: 48,
    priorityF: null, prioritySS: null, savedAt: 1,
  })
  assert.deepEqual(restorePresets([p], 24), [p])
})

test('a malformed setting does not hide other presets or select unsupported stops', () => {
  const data = [
    null, {}, { ...legacy, id: 'bad', iso: -1 }, legacy,
    { ...legacy, id: 'new', focalLength35mm: 12, priorityF: [8, 4], prioritySS: [0, 5], savedAt: 2 },
  ]
  const presets = restorePresets(data, 24)
  assert.equal(presets.length, 2)
  assert.equal(presets[1].focalLength35mm, 24)
  assert.deepEqual(presets[1].priorityF, [4, 8])
  assert.equal(presets[1].prioritySS, null)
})

test('keep the newest ten and reuse gaps in suggested names', () => {
  const all = Array.from({ length: 11 }, (_, i) =>
    ({ ...legacy, id: String(i), name: 'Preset ' + (i + 1), savedAt: i }))
  const presets = restorePresets(all.reverse(), 24)
  assert.equal(presets.length, 10)
  assert.equal(presets[0].name, 'Preset 2')
  assert.equal(nextPresetName(presets), 'Preset 1')
})

test('restored frames stay within five times the main focal length', () => {
  for (const mm of [24, 26]) {
    assert.equal(restorePresets([{ ...legacy, focalLength35mm: 400 }], mm)[0].focalLength35mm, mm * 5)
  }
})

test('camera pattern, zone and half-stop preferences survive a preset round trip', () => {
  const [p] = restorePresets([{ ...legacy, gear: { divisions: 2 }, priorityF: [1.7, 4.8],
    prioritySS: [1/45, 1/6], zoneSysEnabled: true, selectedZone: 3, phoneAperture: 1.8 }], 24)
  assert.equal(p.zoneSysEnabled, true)
  assert.equal(p.selectedZone, 3)
  assert.deepEqual(p.priorityF, [1.7, 4.8])
  assert.deepEqual(p.prioritySS, [1/45, 1/6])
  assert.equal('phoneAperture' in p, false)
  assert.deepEqual(restorePresets([p], 24), [p])
  const [invalid] = restorePresets([{ ...p, zoneSysEnabled: 'false', selectedZone: 8 }], 24)
  assert.equal(invalid.selectedZone, undefined)
  assert.equal(invalid.zoneSysEnabled, undefined)
})
