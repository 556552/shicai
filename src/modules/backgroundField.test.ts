import { describe, expect, it } from 'vitest'
import { DEFAULT_ARTWORK_ENCODING, encodeArtworkField, sampleArtworkLab, type ArtworkField } from './backgroundArtworkField'
import { createBackgroundField, mixBackgroundFields, type CalibratedBackgroundField } from './backgroundField'
import type { ArtworkProfile } from './backgroundMotion'
import { DEFAULT_APPLE_AMBIENT_PALETTE, type AppleAmbientPalette, type RgbUnit } from './backgroundScene'

const paletteA: AppleAmbientPalette = { ...DEFAULT_APPLE_AMBIENT_PALETTE, average: [0.32, -0.04, 0.03],
  leftField: [0.24, -0.07, 0.06], rightField: [0.48, 0.03, -0.03], centerField: [0.36, -0.02, 0.05] }
const paletteB: AppleAmbientPalette = { ...DEFAULT_APPLE_AMBIENT_PALETTE, average: [0.66, 0.08, -0.03],
  leftField: [0.59, 0.12, -0.06], rightField: [0.75, -0.02, 0.07], centerField: [0.70, 0.07, -0.05], colorSpace: 'p3' }
const profileA: ArtworkProfile = { gain: [0.15, 0.25], offset: [0.02, -0.01, 0.01] }
const profileB: ArtworkProfile = { gain: [1.1, 1.4], offset: [-0.03, 0.02, -0.01] }
const lerp = (a: ArrayLike<number>, b: ArrayLike<number>, t: number) => [0, 1, 2].map((c) => a[c] * (1 - t) + b[c] * t)
const keys = ['leftField', 'rightField', 'centerField', 'average'] as const

function artwork(pixel: (x: number, y: number) => RgbUnit, colorSpace: 'srgb' | 'p3' = 'srgb') {
  return encodeArtworkField(new Float64Array(Array.from({ length: 256 }, (_, i) => pixel(i % 16 / 15, Math.floor(i / 16) / 15)).flat()), colorSpace)
}
const artworkA = artwork((x, y) => [0.2 + x * 0.15, -0.08 + y * 0.02, 0.04 + x * 0.03])
const artworkB = artwork((x, y) => [0.75 - x * 0.24, 0.12 - y * 0.09, -0.07 + x * 0.02], 'p3')

function basis(u: number, v: number) {
  const weights = [[0.14, 0.43, 0.65, 0.78], [0.87, 0.54, 0.67, 0.72], [0.51, 0.60, 0.64, 0.65]]
    .map(([x, y, rx, ry]) => Math.exp(-1.8 * (((u - x) / rx) ** 2 + ((v - y) / ry) ** 2)))
  weights.push(0.18)
  const sum = weights.reduce((a, b) => a + b)
  return weights.map((weight) => weight / sum)
}

function imageAt(field: ArtworkField | undefined, u: number, v: number) {
  if (!field) return [0, 0, 0]
  const first = sampleArtworkLab(field, u, v, new Float64Array(3))
  const second = sampleArtworkLab(field, 1 - v, u, new Float64Array(3))
  return lerp(first, second, 0.24)
}

function evaluate(field: CalibratedBackgroundField, u: number, v: number) {
  const image = imageAt(field.artwork, u, v), weights = basis(u, v)
  return [0, 1, 2].map((c) => field.scale[c] * image[c] + field.bias[c]
    + weights.reduce((sum, weight, j) => sum + weight * field.fallback[j][c], 0))
}

// 独立按原始端点公式校准，避免把待测 descriptor 的内部实现当作参照。
function endpoint(art: ArtworkField | undefined, palette: AppleAmbientPalette, profile: ArtworkProfile, u: number, v: number) {
  const weights = basis(u, v)
  const local = art ? imageAt(art, u, v) : [0, 1, 2].map((c) => weights.reduce((sum, weight, j) => sum + weight * palette[keys[j]][c], 0))
  return local.map((value, c) => (value - palette.average[c] - profile.offset[c]) * profile.gain[c ? 1 : 0])
}

function expectMixture(left: CalibratedBackgroundField, right: CalibratedBackgroundField, amount: number) {
  const mixed = mixBackgroundFields(left, right, amount)
  const reencoded = mixed.artwork && mixed.artwork !== left.artwork && mixed.artwork !== right.artwork
  for (let y = 0; y < 6; y += 1) for (let x = 0; x < 8; x += 1) {
    const u = (x + 0.5) / 8, v = (y + 0.5) / 6
    const expected = lerp(evaluate(left, u, v), evaluate(right, u, v), amount), actual = evaluate(mixed, u, v)
    for (let c = 0; c < 3; c += 1) {
      // 中性轴在 encoder 中显式归零，另外计入 ≤1e−6；其余误差为凸采样下的半码阶。
      const encodingError = reencoded ? mixed.artwork!.encoding!.scale[c] / 510 + (c ? 1e-6 : 0) : 0
      expect(Math.abs(actual[c] - expected[c])).toBeLessThanOrEqual(mixed.scale[c] * encodingError + 1e-12)
      expect(mixed.anchor[c]).toBeCloseTo(left.anchor[c] * (1 - amount) + right.anchor[c] * amount, 14)
    }
  }
  return mixed
}

describe('calibrated background field transitions', () => {
  it.each([false, true])('preserves the existing calibrated endpoint (%s artwork)', (hasArtwork) => {
    const art = hasArtwork ? artworkA : undefined
    const field = createBackgroundField(art, paletteA, profileA)
    for (let y = 0; y < 6; y += 1) for (let x = 0; x < 8; x += 1) {
      const u = (x + 0.5) / 8, v = (y + 0.5) / 6, expected = endpoint(art, paletteA, profileA, u, v)
      evaluate(field, u, v).forEach((value, c) => expect(value).toBeCloseTo(expected[c], 14))
    }
    expect(field.anchor).toEqual(lerp(paletteA.average, paletteA.centerField, 0.75))
    expect(field.hasFallback).toBe(!hasArtwork)
  })

  it('returns exact endpoint objects and reuses an unchanged artwork codec', () => {
    const a = createBackgroundField(artworkA, paletteA, profileA), b = createBackgroundField(artworkB, paletteB, profileB)
    expect(mixBackgroundFields(a, b, 0)).toBe(a)
    expect(mixBackgroundFields(a, b, 1)).toBe(b)
    const same = createBackgroundField(artworkA, paletteB, profileB)
    expect(expectMixture(a, same, 0.37).artwork).toBe(artworkA)
  })

  it('eliminates the independently mixed gain × deviation cross term', () => {
    const a = createBackgroundField(artworkA, paletteA, profileA), b = createBackgroundField(artworkB, paletteB, profileB)
    expectMixture(a, b, 0.5)
    const u = 0.23, v = 0.71
    const localA = imageAt(artworkA, u, v), localB = imageAt(artworkB, u, v)
    const expected = lerp(endpoint(artworkA, paletteA, profileA, u, v), endpoint(artworkB, paletteB, profileB, u, v), 0.5)
    const old = [0, 1, 2].map((c) => ((localA[c] + localB[c] - paletteA.average[c] - paletteB.average[c]
      - profileA.offset[c] - profileB.offset[c]) / 2) * (profileA.gain[c ? 1 : 0] + profileB.gain[c ? 1 : 0]) / 2)
    // 旧公式在此确定性输入上超出量化界一个数量级，不能用常量图掩盖交叉项。
    expect(Math.hypot(...old.map((value, c) => value - expected[c]))).toBeGreaterThan(0.04)
  })

  it.each([0.125, 0.5, 0.875])('keeps complete partial fallback on image/no-image interruption (%s)', (amount) => {
    const a = createBackgroundField(undefined, paletteA, profileA), b = createBackgroundField(artworkB, paletteB, profileB)
    const partial = expectMixture(a, b, amount)
    expect(partial.artwork).toBe(artworkB)
    expect(partial.artwork!.encoding).toBe(artworkB.encoding)
    expect(partial.hasFallback).toBe(true)
    expect(partial.scale).toEqual(b.scale.map((value) => value * amount))
    expectMixture(partial, createBackgroundField(artworkA, paletteA, profileA), 0.43)
    expectMixture(partial, a, 0.61)
    expectMixture(b, a, amount)
  })

  it('blends distinct fallback palettes without manufacturing artwork', () => {
    const a = createBackgroundField(undefined, paletteA, profileA), b = createBackgroundField(undefined, paletteB, profileB)
    const mixed = expectMixture(a, b, 0.64)
    expect(mixed.artwork).toBeUndefined()
    expect(mixed.scale).toEqual([0, 0, 0])
    expect(mixed.hasFallback).toBe(true)
  })

  it('decodes independent legacy/adaptive ranges before snapshot mixing across source gamut tags', () => {
    const pixels = new Uint8Array(1024)
    for (let i = 0; i < 256; i += 1) pixels.set([40 + i % 16 * 8, 100 + Math.floor(i / 16) * 2, 150 - i % 16, 255], i * 4)
    const legacy: ArtworkField = { pixels, size: 16, colorSpace: 'srgb' }
    const a = createBackgroundField(legacy, paletteA, profileA), b = createBackgroundField(artworkB, paletteB, profileB)
    const mixed = expectMixture(a, b, 0.39)
    expect(mixed.artwork!.colorSpace).toBe('p3')
    expect(mixed.artwork!.encoding).not.toBe(DEFAULT_ARTWORK_ENCODING)
    expect(legacy.encoding).toBeUndefined()
    expect(artworkB.encoding).toEqual(b.artwork!.encoding)
    const sameCanonical = createBackgroundField({ ...artworkA, colorSpace: 'p3' }, paletteA, profileA)
    expectMixture(createBackgroundField(artworkA, paletteA, profileA), sameCanonical, 0.51)
  })

  it('keeps repeated rapid switches bounded and does not invent source statistics for a snapshot', () => {
    const original = JSON.stringify({ a: [...artworkA.pixels], b: [...artworkB.pixels], paletteA, paletteB })
    const targets = [createBackgroundField(artworkA, paletteA, profileA), createBackgroundField(artworkB, paletteB, profileB),
      createBackgroundField(undefined, paletteA, profileA)]
    let current = targets[2]
    for (let index = 0; index < 18; index += 1) {
      current = expectMixture(current, targets[index % 3], [0.15, 0.4, 0.65][index % 3])
      expect(current.fallback).toHaveLength(4)
      expect(current.scale).toHaveLength(3)
      if (current.artwork) {
        expect(current.artwork.pixels.byteLength).toBe(1024)
        expect(current.artwork.size).toBe(16)
        expect(current.artwork.statistics).toBeUndefined()
        expect(current.artwork.targetLStd).toBeUndefined()
        expect(current.artwork.targetABStd).toBeUndefined()
      }
    }
    expect(JSON.stringify({ a: [...artworkA.pixels], b: [...artworkB.pixels], paletteA, paletteB })).toBe(original)
  })

  it('handles a zero contribution axis and exact neutral fallback without invalid normalized weights', () => {
    const palette: AppleAmbientPalette = { ...paletteA, average: [0, 0, 0], leftField: [0, 0, 0], rightField: [0, 0, 0], centerField: [0, 0, 0] }
    const profile: ArtworkProfile = { gain: [0, 0.5], offset: [0, 0, 0] }
    const a = createBackgroundField(artworkA, paletteA, profile), b = createBackgroundField(artworkB, paletteB, profile)
    const mixed = expectMixture(a, b, 0.5)
    expect(mixed.scale[0]).toBe(0)
    expect([...mixed.artwork!.pixels].every(Number.isFinite)).toBe(true)
    expect(createBackgroundField(undefined, palette, profile).hasFallback).toBe(false)
    const emptyA = createBackgroundField(artworkA, paletteA, { ...profile, gain: [0, 0] })
    expect(mixBackgroundFields(emptyA, emptyA, 0.5).artwork).toBeUndefined()
  })
})