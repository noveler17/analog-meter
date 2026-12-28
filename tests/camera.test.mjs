import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraSettings, changedExposure, estimateEV100, withLens } from '../src/lib/camera-exposure.ts'

const track = { iso: 100, exposureTime: 100, fNumber: 2 }
const base = cameraSettings(track)

test('camera estimate uses W3C 100 microsecond units and exactly one sampled area correction', () => {
  const ev = Math.log2(400)
  assert.equal(estimateEV100(base, 0.2, 0.2), ev)
  assert.equal(estimateEV100(base, 0.4, 0.2), ev + 1)
  assert.equal(estimateEV100(base, 0.1, 0.2), ev - 1)
  assert.equal(estimateEV100(cameraSettings({ ...track, iso: 200 }), 0.1, 0.1), Math.log2(200))
  assert.equal(estimateEV100(cameraSettings({ ...track, exposureTime: 10000 }), 0.1, 0.1), 2)
})

test('a confirmed lens fills only an absent aperture, never missing ISO or shutter', () => {
  const partial = { iso: 100, exposureTime: 100 }
  assert.equal(estimateEV100(cameraSettings(partial), 0.2, 0.2), null)
  assert.deepEqual(withLens(cameraSettings(partial), 2), base)
  assert.deepEqual(withLens(cameraSettings(track), 8), base)
  assert.equal(estimateEV100(withLens(cameraSettings(undefined), 2), 0.2, 0.2), null)
  for (const field of Object.keys(track)) {
    for (const value of [undefined, -1, 0, Infinity, NaN, '2']) {
      const settings = cameraSettings({ ...track, [field]: value })
      assert.equal(estimateEV100(settings, 0.2, 0.2), null)
    }
  }
  for (const light of [0, 0.0001, 1, NaN]) {
    assert.equal(estimateEV100(base, light, 0.2), null)
    assert.equal(estimateEV100(base, 0.2, light), null)
  }
})

test('manual reference expires on metadata loss, lens or accumulated exposure change', () => {
  assert.equal(changedExposure(base, cameraSettings(track)), false)
  assert.equal(changedExposure(base, cameraSettings({ ...track, iso: 110 })), false)
  assert.equal(changedExposure(base, cameraSettings({ ...track, iso: 120, exposureTime: 120 })), true)
  assert.equal(changedExposure(base, cameraSettings({ ...track, fNumber: 2.8 })), true)
  assert.equal(changedExposure(base, cameraSettings({ ...track, exposureTime: undefined })), true)
  assert.equal(changedExposure(cameraSettings(undefined), cameraSettings(undefined)), false)
})

test('film framing uses both diagonals and keeps a reachable lens consistent after rotation', async () => {
  const { filmFrame, sampleRect } = await import('../src/lib/geometry.ts')
  for (const [w, h, aspect, min] of [[3,4,1.5,33], [4,3,1.5,25], [3,4,2/3,25], [4,3,2/3,33], [9,16,1.5,44]]) {
    assert.deepEqual(filmFrame(24, w / h, aspect, 24), {minimum:min, mm:min, zoom:1})
    const { zoom } = filmFrame(24, w / h, aspect, 50)
    const frame = sampleRect(w, h, zoom, undefined, aspect)
    assert(Math.abs(Math.hypot(frame.width, frame.height) / Math.max(w,h) - 24 * 5 / (4 * 50)) < 1e-8)
  }
})
