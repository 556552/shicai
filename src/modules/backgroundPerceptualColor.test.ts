import { describe, expect, it } from 'vitest'
import { fitGamut, labToLinear, labToRgb, packLab, rgbToLab, unpackLab, type Lab } from './backgroundPerceptualColor'

describe('canonical perceptual background colors', () => {
  it.each(['srgb', 'p3'] as const)('roundtrips source swatches without clipping %s coordinates early', (space) => {
    for (let r = 0; r <= 4; r++) for (let g = 0; g <= 4; g++) for (let b = 0; b <= 4; b++) {
      const color: Lab = [r / 4, g / 4, b / 4]
      const restored = labToRgb(rgbToLab(color, space), space)
      color.forEach((channel, i) => expect(restored[i]).toBeCloseTo(channel, 4))
    }
  })

  it('uses D65 reference colors and an exact quantized neutral', () => {
    const red = rgbToLab([1, 0, 0])
    expect(red[0]).toBeCloseTo(0.627955, 5)
    expect(red[1]).toBeCloseTo(0.224863, 5)
    expect(red[2]).toBeCloseTo(0.125846, 5)
    for (const gray of [0, 1 / 255, 0.1, 0.5, 1]) {
      const packed = packLab(rgbToLab([gray, gray, gray])).map((channel) => Math.round(channel * 255) / 255) as Lab
      const decoded = unpackLab(packed)
      expect(decoded[1]).toBe(0)
      expect(decoded[2]).toBe(0)
      expect(Math.abs(labToRgb(decoded)[0] - gray)).toBeLessThan(1 / 255)
    }
  })

  it('preserves out-of-sRGB P3 chroma until the output gamut is known', () => {
    const source = rgbToLab([1, 0, 0], 'p3')
    expect(labToLinear(source).some((channel) => channel < 0 || channel > 1)).toBe(true)
    const reduced = fitGamut(source)
    expect(reduced[0]).toBe(source[0])
    expect(Math.atan2(reduced[2], reduced[1])).toBeCloseTo(Math.atan2(source[2], source[1]), 6)
    expect(Math.hypot(reduced[1], reduced[2])).toBeLessThan(Math.hypot(source[1], source[2]))
    expect(labToLinear(reduced).every((channel) => channel >= -0.000001 && channel <= 1.000001)).toBe(true)
  })

  it('mixes perceived lightness without a bright white halo', () => {
    const black = rgbToLab([0, 0, 0]), white = rgbToLab([1, 1, 1])
    const middle = black.map((channel, i) => (channel + white[i]) / 2) as Lab
    const rgb = labToRgb(middle)
    expect(rgb[0] * 255).toBeGreaterThan(98)
    expect(rgb[0] * 255).toBeLessThan(101)
    expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(0.00001)
  })
})