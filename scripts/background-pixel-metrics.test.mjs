import assert from 'node:assert/strict'
import test from 'node:test'
import { compareBackgroundPixels } from './background-pixel-metrics.mjs'

const PROVENANCE = { artworkSha256: 'a'.repeat(64), colorSpace: 'srgb', lossless: true, phaseEpoch: 'verified-shared-clock', elapsedSeconds: 4 }
const frame = (width = 3, height = 2) => ({ width, height, rgba: new Uint8Array(width * height * 4), provenance: { ...PROVENANCE } })
const compare = (reference, candidate, options = {}) => compareBackgroundPixels({
  reference, candidate, safeMask: new Uint8Array(reference.width * reference.height).fill(1), ...options,
})

test('exact certification requires identical coordinates, all RGBA channels and verified provenance', () => {
  const image = frame()
  const result = compare(image, structuredClone(image))
  assert.equal(result.verdict, 'pixel-exact')
  assert.equal(result.pixelExact, true)
  assert.deepEqual(result.reasons, [])
  assert.deepEqual(result.diagnostics.rgba, { signedMean: 0, mae: 0, rmse: 0, max: 0 })
  assert.deepEqual(result.roi, { pixels: 6, totalPixels: 6, coverage: 1, bounds: { x: 0, y: 0, width: 3, height: 2 } })
  assert.equal(result.diagnostics.identicalFraction, 1)
  assert.equal(result.diagnostics.changedBounds, null)
  assert.equal(result.diagnostics.thresholdExceededBounds, null)
})

test('one changed pixel is measured at its original coordinate, including signed and alpha errors', () => {
  const reference = frame()
  reference.rgba.fill(100)
  const candidate = structuredClone(reference)
  candidate.rgba.set([110, 80, 130, 60], 5 * 4)
  const result = compare(reference, candidate, { channelThreshold: 10 })
  assert.equal(result.verdict, 'different')
  assert.equal(result.pixelExact, false)
  assert.equal(result.diagnostics.changedPixels, 1)
  assert.equal(result.diagnostics.identicalFraction, 5 / 6)
  assert.equal(result.diagnostics.thresholdExceededFraction, 1 / 6)
  assert.deepEqual(result.diagnostics.changedBounds, { x: 2, y: 1, width: 1, height: 1 })
  assert.deepEqual(result.diagnostics.thresholdExceededBounds, result.diagnostics.changedBounds)
  assert.deepEqual(result.diagnostics.perChannel.g, { signedMean: -20 / 6, mae: 20 / 6, rmse: Math.sqrt(400 / 6), max: 20 })
  assert.deepEqual(result.diagnostics.rgb, { signedMean: 20 / 18, mae: 60 / 18, rmse: Math.sqrt(1400 / 18), max: 30 })
  assert.deepEqual(result.diagnostics.rgba, { signedMean: -20 / 24, mae: 100 / 24, rmse: Math.sqrt(3000 / 24), max: 40 })
})

test('equal histograms and equal global means do not hide spatial pixel differences', () => {
  const reference = frame(2, 1)
  reference.rgba.set([0, 0, 0, 255, 255, 255, 255, 255])
  const candidate = structuredClone(reference)
  candidate.rgba.set([255, 255, 255, 255, 0, 0, 0, 255])
  const result = compare(reference, candidate)
  assert.equal(result.verdict, 'different')
  assert.equal(result.diagnostics.rgb.signedMean, 0)
  assert.equal(result.diagnostics.rgb.mae, 255)
  assert.equal(result.diagnostics.identicalFraction, 0)
})

test('explicit UI exclusion measures only selected pixels and preserves the ROI boundary', () => {
  const reference = frame()
  const candidate = structuredClone(reference)
  candidate.rgba.fill(255)
  candidate.rgba.fill(0, 4 * 4, 5 * 4)
  const result = compare(reference, candidate, { safeMask: new Uint8Array([0, 0, 0, 0, 1, 0]) })
  assert.equal(result.verdict, 'pixel-exact')
  assert.deepEqual(result.roi, { pixels: 1, totalPixels: 6, coverage: 1 / 6, bounds: { x: 1, y: 1, width: 1, height: 1 } })
})

test('approximation tolerances never relabel a changed pixel as exact', () => {
  const reference = frame()
  const candidate = structuredClone(reference)
  candidate.rgba[0] = 5
  const boundary = compare(reference, candidate, { channelThreshold: 5 })
  assert.equal(boundary.verdict, 'within-threshold')
  assert.equal(boundary.pixelExact, false)
  assert.equal(boundary.diagnostics.changedPixels, 1)
  assert.equal(boundary.diagnostics.thresholdExceededPixels, 0)
  assert.equal(compare(reference, candidate, { channelThreshold: 4 }).verdict, 'different')
  assert.equal(compare(reference, candidate, { maxBadFraction: 1 / 6 }).verdict, 'within-threshold')
})

test('unknown or missing provenance cannot certify even byte-identical input, while diagnostics remain available', () => {
  for (const patch of [undefined, {}, { ...PROVENANCE, phaseEpoch: 'unknown' }, { ...PROVENANCE, phaseEpoch: 'unknown/apple-clock' },
    { ...PROVENANCE, phaseEpoch: '' }, { ...PROVENANCE, elapsedSeconds: null }, { ...PROVENANCE, elapsedSeconds: NaN },
    { ...PROVENANCE, elapsedSeconds: Infinity }, { ...PROVENANCE, artworkSha256: 'not-a-hash' }, { ...PROVENANCE, colorSpace: 'display-p3' }]) {
    const reference = frame()
    const candidate = { ...structuredClone(reference), provenance: patch }
    const result = compare(reference, candidate)
    assert.equal(result.verdict, 'incomparable')
    assert.equal(result.pixelExact, false)
    assert.ok(result.reasons.length > 0)
    assert.equal(result.diagnostics.identicalFraction, 1)
  }
})

test('valid but different source or phase provenance is rejected without suppressing diagnostic differences', () => {
  for (const [key, value] of [['artworkSha256', 'b'.repeat(64)], ['phaseEpoch', 'other-clock'], ['elapsedSeconds', 4.0001]]) {
    const reference = frame()
    const candidate = structuredClone(reference)
    candidate.provenance[key] = value
    candidate.rgba[0] = 1
    const result = compare(reference, candidate, { channelThreshold: 255, maxBadFraction: 1 })
    assert.equal(result.verdict, 'incomparable')
    assert.ok(result.reasons.includes(`${key}: mismatch`))
    assert.equal(result.diagnostics.changedPixels, 1)
  }
})

test('JPEG or unproven lossless captures cannot certify even identical decoded RGBA bytes', () => {
  for (const lossless of [false, undefined, null, 'true']) {
    const reference = frame()
    reference.provenance.lossless = lossless
    const candidate = structuredClone(reference)
    const result = compare(reference, candidate)
    assert.equal(result.verdict, 'incomparable')
    assert.equal(result.pixelExact, false)
    assert.ok(result.reasons.includes('reference.lossless: missing-or-invalid'))
    assert.ok(result.reasons.includes('candidate.lossless: missing-or-invalid'))
    assert.equal(result.diagnostics.identicalFraction, 1)
    assert.equal(result.diagnostics.rgba.mae, 0)
  }
})

test('dimension mismatch never aligns, crops or silently measures differently shaped buffers', () => {
  const result = compare(frame(3, 2), frame(2, 3))
  assert.equal(result.verdict, 'incomparable')
  assert.equal(result.pixelExact, false)
  assert.ok(result.reasons.includes('dimensions: mismatch'))
  assert.equal(result.diagnostics, null)
})

test('malformed frames, empty or nonbinary masks and invalid tolerances fail closed', () => {
  const reference = frame()
  const candidate = frame()
  for (const invalid of [undefined, { ...reference, width: 1.5 }, { ...reference, height: 0 }, { ...reference, rgba: new Uint8Array(23) },
    { ...reference, rgba: new Float32Array(24) }, { ...reference, rgba: Array(24).fill(0) }]) {
    assert.throws(() => compareBackgroundPixels({ reference: invalid, candidate, safeMask: new Uint8Array(6).fill(1) }), TypeError)
    assert.throws(() => compareBackgroundPixels({ reference, candidate: invalid, safeMask: new Uint8Array(6).fill(1) }), TypeError)
  }
  for (const safeMask of [undefined, new Uint8Array(5), new Uint8Array(7), new Uint8Array(6), new Uint8Array([0, 1, 0, 0, 0, 2]), Array(6).fill(1)]) {
    assert.throws(() => compare(reference, candidate, { safeMask }), /safeMask/)
  }
  for (const options of [{ channelThreshold: -1 }, { channelThreshold: 256 }, { channelThreshold: NaN }, { maxBadFraction: -0.01 },
    { maxBadFraction: 1.01 }, { maxBadFraction: Infinity }, { channelThreshold: '5' }]) {
    assert.throws(() => compare(reference, candidate, options), RangeError)
  }
})