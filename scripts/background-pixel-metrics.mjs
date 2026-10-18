const CHANNELS = ['r', 'g', 'b', 'a']
const isBytes = (value) => value instanceof Uint8Array || value instanceof Uint8ClampedArray

function validateFrame(frame, label) {
  const { width, height, rgba } = frame ?? {}
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1
    || !Number.isSafeInteger(width * height * 4) || !isBytes(rgba) || rgba.length !== width * height * 4) {
    throw new TypeError(`${label} must contain positive integer width/height and exactly width * height * 4 RGBA8 bytes`)
  }
}

function includePoint(bounds, x, y) {
  bounds.left = Math.min(bounds.left, x)
  bounds.top = Math.min(bounds.top, y)
  bounds.right = Math.max(bounds.right, x)
  bounds.bottom = Math.max(bounds.bottom, y)
}

const emptyBounds = () => ({ left: Infinity, top: Infinity, right: -1, bottom: -1 })
const rectangle = (bounds) => bounds.right < 0 ? null : ({
  x: bounds.left, y: bounds.top, width: bounds.right - bounds.left + 1, height: bounds.bottom - bounds.top + 1,
})

function provenanceIssues(reference, candidate) {
  const issues = []
  // SHA and clock provenance must be verified by the capture harness, never inferred from visually similar frames.
  const rules = {
    artworkSha256: (value) => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value),
    colorSpace: (value) => value === 'srgb',
    lossless: (value) => value === true,
    phaseEpoch: (value) => typeof value === 'string' && value.trim() === value && value.length > 0
      && !/^(unknown|unavailable|unobserved|unsynchronized|n\/a|null|undefined)(?:$|[-:/\s])/i.test(value),
    elapsedSeconds: (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
  }
  for (const [key, valid] of Object.entries(rules)) {
    const first = reference?.[key]
    const second = candidate?.[key]
    if (!valid(first)) issues.push(`reference.${key}: missing-or-invalid`)
    if (!valid(second)) issues.push(`candidate.${key}: missing-or-invalid`)
    const same = key === 'artworkSha256' && valid(first) && valid(second)
      ? first.toLowerCase() === second.toLowerCase() : first === second
    if (valid(first) && valid(second) && !same) issues.push(`${key}: mismatch`)
  }
  return issues
}

/**
 * Offline, coordinate-preserving RGBA8 comparison. The caller supplies top-left, straight-alpha sRGB bytes
 * and an explicit binary safeMask (1 = include). This function never resizes, aligns, blurs or ignores alpha.
 * Unknown source/clock/color or lossy capture provenance permits diagnostics, but cannot certify pixel equality.
 */
export function compareBackgroundPixels({ reference, candidate, safeMask, channelThreshold = 0, maxBadFraction = 0 }) {
  validateFrame(reference, 'reference')
  validateFrame(candidate, 'candidate')
  const { width, height } = reference
  if (!isBytes(safeMask) || safeMask.length !== width * height) throw new TypeError('safeMask must contain width * height binary bytes')
  if (!Number.isFinite(channelThreshold) || channelThreshold < 0 || channelThreshold > 255
    || !Number.isFinite(maxBadFraction) || maxBadFraction < 0 || maxBadFraction > 1) {
    throw new RangeError('channelThreshold must be within 0..255 and maxBadFraction within 0..1')
  }
  const selectedBounds = emptyBounds()
  let pixels = 0
  for (let index = 0; index < safeMask.length; index += 1) {
    if (safeMask[index] !== 0 && safeMask[index] !== 1) throw new TypeError('safeMask values must be 0 or 1')
    if (safeMask[index] === 0) continue
    pixels += 1
    includePoint(selectedBounds, index % width, Math.floor(index / width))
  }
  if (pixels === 0) throw new RangeError('safeMask must select at least one pixel')
  const reasons = provenanceIssues(reference.provenance, candidate.provenance)
  if (candidate.width !== width || candidate.height !== height) reasons.push('dimensions: mismatch')
  const result = {
    comparable: reasons.length === 0, reasons, verdict: 'incomparable', pixelExact: false,
    thresholds: { channelThreshold, maxBadFraction },
    roi: { pixels, totalPixels: width * height, coverage: pixels / (width * height), bounds: rectangle(selectedBounds) },
    diagnostics: null,
  }
  if (candidate.width !== width || candidate.height !== height) return result

  const accumulators = CHANNELS.map(() => ({ signed: 0, absolute: 0, squared: 0, max: 0 }))
  const changedBounds = emptyBounds()
  const exceededBounds = emptyBounds()
  let changedPixels = 0
  let thresholdExceededPixels = 0
  for (let index = 0; index < safeMask.length; index += 1) {
    if (safeMask[index] === 0) continue
    let maximum = 0
    for (let channel = 0; channel < 4; channel += 1) {
      const difference = candidate.rgba[index * 4 + channel] - reference.rgba[index * 4 + channel]
      const absolute = Math.abs(difference)
      const accumulator = accumulators[channel]
      accumulator.signed += difference
      accumulator.absolute += absolute
      accumulator.squared += difference * difference
      accumulator.max = Math.max(accumulator.max, absolute)
      maximum = Math.max(maximum, absolute)
    }
    if (maximum > 0) {
      changedPixels += 1
      includePoint(changedBounds, index % width, Math.floor(index / width))
    }
    if (maximum > channelThreshold) {
      thresholdExceededPixels += 1
      includePoint(exceededBounds, index % width, Math.floor(index / width))
    }
  }
  const summarize = (values) => ({
    signedMean: values.reduce((sum, value) => sum + value.signed, 0) / (pixels * values.length),
    mae: values.reduce((sum, value) => sum + value.absolute, 0) / (pixels * values.length),
    rmse: Math.sqrt(values.reduce((sum, value) => sum + value.squared, 0) / (pixels * values.length)),
    max: Math.max(...values.map((value) => value.max)),
  })
  result.diagnostics = {
    perChannel: Object.fromEntries(CHANNELS.map((channel, index) => [channel, summarize([accumulators[index]])])),
    rgb: summarize(accumulators.slice(0, 3)), rgba: summarize(accumulators),
    changedPixels, identicalFraction: (pixels - changedPixels) / pixels, changedBounds: rectangle(changedBounds),
    thresholdExceededPixels, thresholdExceededFraction: thresholdExceededPixels / pixels,
    thresholdExceededBounds: rectangle(exceededBounds),
  }
  if (result.comparable) {
    result.pixelExact = changedPixels === 0
    result.verdict = result.pixelExact ? 'pixel-exact'
      : thresholdExceededPixels / pixels <= maxBadFraction ? 'within-threshold' : 'different'
  }
  return result
}