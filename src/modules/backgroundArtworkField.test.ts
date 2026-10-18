import { afterEach, describe, expect, it, vi } from 'vitest'
import { labToRgb, packLab, rgbToLab } from './backgroundPerceptualColor'
import { ARTWORK_FIELD_SIZE, artworkFieldFromPixels, convertArtworkField, createArtworkField, DEFAULT_ARTWORK_ENCODING, encodeArtworkField, measureArtworkField, sampleArtworkLab, type ArtworkField } from './backgroundArtworkField'

function imagePixels(pixel: (x: number, y: number) => number[], width = 64, height = 64) {
  return new Uint8ClampedArray(Array.from({ length: width * height }, (_, i) => pixel(i % width, Math.floor(i / width))).flat())
}

function colorAt(field: ArtworkField, x: number, y: number) {
  const lab = sampleArtworkLab(field, (x + 0.5) / ARTWORK_FIELD_SIZE, (y + 0.5) / ARTWORK_FIELD_SIZE, new Float64Array(3))
  return [...labToRgb([lab[0], lab[1], lab[2]]).map((value) => Math.round(value * 255)), 255]
}

afterEach(() => vi.unstubAllGlobals())

describe('bounded artwork color fields', () => {
  it.each([0, 1, 8, 40, 128, 255])('preserves neutral source values and near-black precision (%i)', (gray) => {
    const field = artworkFieldFromPixels(imagePixels(() => [gray, gray, gray, 255]), 64, 64)!
    expect(field.size).toBe(16)
    expect(field.pixels.length).toBe(16 * 16 * 4)
    for (let i = 0; i < field.pixels.length; i += 4) {
      expect(field.pixels[i + 1]).toBe(128)
      expect(field.pixels[i + 2]).toBe(128)
      expect(Math.abs(colorAt(field, i / 4 % 16, Math.floor(i / 64))[0] - gray)).toBeLessThanOrEqual(1)
    }
  })

  it('preserves the source spatial color structure while softening sharp boundaries', () => {
    const field = artworkFieldFromPixels(imagePixels((x) => x < 32 ? [240, 30, 10, 255] : [10, 30, 230, 255]), 64, 64)!
    expect(colorAt(field, 1, 8)[0]).toBeGreaterThan(235)
    expect(colorAt(field, 14, 8)[2]).toBeGreaterThan(225)
    const boundary = colorAt(field, 7, 8)
    expect(boundary[0]).toBeGreaterThan(110)
    expect(boundary[2]).toBeGreaterThan(80)
    expect(boundary[0]).toBeLessThan(240)
    expect(boundary[2]).toBeLessThan(230)
  })

  it('filters in perceptual lightness rather than turning small white details into glare', () => {
    const field = artworkFieldFromPixels(imagePixels((x, y) => {
      const value = (x + y) % 2 ? 255 : 0
      return [value, value, value, 255]
    }), 64, 64)!
    const center = colorAt(field, 8, 8)
    expect(center[0]).toBeGreaterThanOrEqual(98)
    expect(center[0]).toBeLessThanOrEqual(101)
    expect(center[1]).toBe(center[0])
    expect(center[2]).toBe(center[0])
  })

  it('removes thin white source details without erasing broad brightness regions', () => {
    const field = artworkFieldFromPixels(imagePixels((x) => {
      const value = x === 16 || x === 48 ? 255 : x < 32 ? 25 : 95
      return [value, value, value, 255]
    }), 64, 64)!
    const row = Array.from({ length: 16 }, (_, x) => colorAt(field, x, 8)[0])
    expect(Math.max(...row)).toBeLessThan(130)
    expect(row[13] - row[2]).toBeGreaterThan(35)
    expect(Math.max(...row.slice(1).map((value, i) => Math.abs(value - row[i])))).toBeLessThan(35)
  })

  it('ignores transparent dirty RGB, avoids dark alpha fringes, and fills empty areas from visible colors', () => {
    const field = artworkFieldFromPixels(imagePixels((x) => x < 8 ? [210, 40, 20, 64] : [0, 255, 255, 0]), 64, 64)!
    for (const x of [0, 3, 8, 15]) colorAt(field, x, 8).slice(0, 3).forEach((channel, index) =>
      expect(Math.abs(channel - [210, 40, 20][index])).toBeLessThanOrEqual(3))
    expect(artworkFieldFromPixels(imagePixels(() => [255, 0, 255, 0]), 64, 64)).toBeNull()
  })

  it('weights partial alpha before normalizing color and preserves the source gamut tag', () => {
    const field = artworkFieldFromPixels(imagePixels((x, y) => (x + y) % 2 ? [255, 0, 0, 255] : [0, 0, 255, 128]), 64, 64, 'p3')!
    expect(field.colorSpace).toBe('p3')
    const actual = sampleArtworkLab(field, 8.5 / 16, 8.5 / 16, new Float64Array(3))
    const red = rgbToLab([1, 0, 0], 'p3')
    const blue = rgbToLab([0, 0, 1], 'p3')
    for (let channel = 0; channel < 3; channel += 1) {
      expect(actual[channel]).toBeCloseTo((red[channel] + blue[channel] * 128 / 255) / (1 + 128 / 255), 2)
    }
  })

  it('keeps a canonical perceptual field unchanged across destination gamut changes', () => {
    const source = artworkFieldFromPixels(imagePixels(() => [255, 0, 0, 255]), 64, 64)!
    expect(convertArtworkField(source, 'srgb')).toBe(source)
    const converted = convertArtworkField(source, 'p3')
    expect(converted.colorSpace).toBe('p3')
    expect(converted.pixels).toBe(source.pixels)
    expect(converted.palette).toBe(source.palette)
    expect(converted.encoding).toBe(source.encoding)
    expect(convertArtworkField(converted, 'srgb').pixels).toBe(source.pixels)
    const wide = artworkFieldFromPixels(imagePixels(() => [255, 0, 0, 255]), 64, 64, 'p3')!
    // Wide source chroma must survive until final output mapping, rather than being clipped to sRGB.
    expect(wide.palette!.average[1]).toBeGreaterThan(source.palette!.average[1])
  })

  it('keeps low-contrast spatial color instead of collapsing it to a constant RGBA8 code', () => {
    const field = artworkFieldFromPixels(imagePixels((x) => x < 32 ? [48, 128, 48, 255] : [48, 129, 48, 255]), 64, 64)!
    const left = sampleArtworkLab(field, 0.5 / 16, 8.5 / 16, new Float64Array(3))
    const right = sampleArtworkLab(field, 15.5 / 16, 8.5 / 16, new Float64Array(3))
    expect(field.targetLStd).toBeGreaterThan(0)
    expect(right[0] - left[0]).toBeGreaterThan(0.0025)
    expect(Math.hypot(right[1] - left[1], right[2] - left[2])).toBeGreaterThan(0.001)
  })

  it('decodes existing canonical fields without adaptive metadata', () => {
    const pixels = new Uint8Array(16 * 16 * 4)
    for (let index = 0; index < pixels.length; index += 4) pixels.set([73, 148, 102, 255], index)
    const legacy: ArtworkField = { pixels, size: 16, colorSpace: 'srgb' }
    const actual = sampleArtworkLab(legacy, 0.37, 0.68, new Float64Array(3))
    expect(actual[0]).toBeCloseTo(73 / 255, 14)
    expect(actual[1]).toBeCloseTo((148 - 128) / 255 * 0.8, 14)
    expect(actual[2]).toBeCloseTo((102 - 128) / 255 * 0.8, 14)
    expect(sampleArtworkLab({ ...legacy, encoding: DEFAULT_ARTWORK_ENCODING }, 0.37, 0.68, new Float64Array(3))).toEqual(actual)
    expect(measureArtworkField(legacy).meanL).toBeCloseTo(actual[0], 14)
  })

  it.each(['srgb', 'p3'] as const)('bounds affine quantization error in every axis (%s)', (colorSpace) => {
    const samples = new Float64Array(16 * 16 * 3)
    for (let index = 0; index < 16 * 16; index += 1) {
      samples.set([0.31 + index / 255 * 0.17, -0.08 + Math.sin(index * 0.37) * 0.02, 0.03 + Math.cos(index * 0.23) * 0.01], index * 3)
    }
    const field = encodeArtworkField(samples, colorSpace)
    expect(field.colorSpace).toBe(colorSpace)
    expect(field.pixels.length).toBe(16 * 16 * 4)
    let adaptiveError = 0
    let canonicalError = 0
    for (let index = 0; index < 16 * 16; index += 1) {
      const actual = sampleArtworkLab(field, (index % 16 + 0.5) / 16, (Math.floor(index / 16) + 0.5) / 16, new Float64Array(3))
      const color = [samples[index * 3], samples[index * 3 + 1], samples[index * 3 + 2]] as [number, number, number]
      const canonical = packLab(color).map((value) => Math.round(value * 255) / 255)
      for (let channel = 0; channel < 3; channel += 1) {
        expect(Math.abs(actual[channel] - color[channel])).toBeLessThanOrEqual(field.encoding!.scale[channel] / 510 + 1e-12)
        adaptiveError += (actual[channel] - color[channel]) ** 2
        const decoded = canonical[channel] * DEFAULT_ARTWORK_ENCODING.scale[channel] + DEFAULT_ARTWORK_ENCODING.offset[channel]
        canonicalError += (decoded - color[channel]) ** 2
      }
    }
    expect(adaptiveError).toBeLessThan(canonicalError / 100)
  })

  it('represents uniform color and numerical neutral without inventing spatial variation', () => {
    const field = encodeArtworkField(new Float64Array(Array.from({ length: 256 }, () => [0.378912, 1e-8, -2e-8]).flat()))
    expect(field.encoding!.scale).toEqual([0, 0, 0])
    for (let index = 0; index < field.pixels.length; index += 4) expect([...field.pixels.slice(index, index + 4)]).toEqual([0, 128, 128, 255])
    expect([...sampleArtworkLab(field, 0.71, 0.23, new Float64Array(3))]).toEqual([0.378912, 0, 0])
    expect(measureArtworkField(field).lStd).toBeLessThan(1e-7)
    const colored = encodeArtworkField(new Float64Array(Array.from({ length: 256 }, () => [0.4, -0.12, 0.07]).flat()))
    expect([...sampleArtworkLab(colored, 0.23, 0.67, new Float64Array(3))]).toEqual([0.4, -0.12, 0.07])
  })

  it('rejects incomplete or nonfinite float fields before encoding', () => {
    expect(() => encodeArtworkField(new Float64Array(767))).toThrow(RangeError)
    const invalid = new Float64Array(768)
    invalid[42] = NaN
    expect(() => encodeArtworkField(invalid)).toThrow(RangeError)
  })

  it('caps source reads at 64 × 64 RGBA samples even for huge source dimensions', () => {
    let reads = 0
    const data = new Proxy({ length: 400_000_000 }, {
      get(target, key) {
        if (key === 'length') return target.length
        reads += 1
        return Number(key) % 4 === 3 ? 255 : 64
      },
    }) as ArrayLike<number>
    const field = artworkFieldFromPixels(data, 100_000, 1000)!
    expect(Math.abs(colorAt(field, 8, 8)[0] - 64)).toBeLessThanOrEqual(1)
    expect(reads).toBe(64 * 64 * 4)
  })

  it.each([[0, 1], [1, 0], [-1, 64], [1.5, 64], [Infinity, 1], [64, 65]])('rejects invalid or incomplete input %j × %j', (width, height) => {
    expect(artworkFieldFromPixels(imagePixels(() => [128, 128, 128, 255]), width, height)).toBeNull()
  })

  it('rejects nonfinite source data without contaminating a visible neutral sample', () => {
    const data = Array.from({ length: 16 }, () => [NaN, Infinity, 0, 255]).flat()
    expect(artworkFieldFromPixels(data, 4, 4)).toBeNull()
    data.splice(0, 4, 75, 75, 75, 255)
    const field = artworkFieldFromPixels(data, 4, 4)!
    expect(Math.abs(colorAt(field, 8, 8)[0] - 75)).toBeLessThanOrEqual(1)
  })

  it('uses bounded P3 Canvas sampling and releases its backing store', () => {
    const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({
      data: imagePixels(() => [200, 40, 20, 255]), colorSpace: 'display-p3',
    })) }
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => context) }
    vi.stubGlobal('document', { createElement: () => canvas })
    const source = {} as HTMLImageElement
    const field = createArtworkField(source, 'p3')!
    expect(field.colorSpace).toBe('p3')
    expect(context.drawImage).toHaveBeenCalledWith(source, 0, 0, 64, 64)
    expect(context.getImageData).toHaveBeenCalledWith(0, 0, 64, 64, { colorSpace: 'display-p3' })
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)
  })

  it('uses the actual sRGB fallback when older Canvas rejects P3 options', () => {
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn().mockImplementationOnce(() => { throw new Error('unsupported') })
        .mockReturnValue({ data: imagePixels(() => [64, 64, 64, 255]), colorSpace: 'srgb' }),
    }
    const canvas = { width: 0, height: 0, getContext: vi.fn().mockImplementationOnce(() => { throw new Error('unsupported') }).mockReturnValue(context) }
    vi.stubGlobal('document', { createElement: () => canvas })
    expect(createArtworkField({} as HTMLImageElement, 'p3')?.colorSpace).toBe('srgb')
    expect(context.getImageData).toHaveBeenLastCalledWith(0, 0, 64, 64)
  })

  it('returns null for tainted/unsupported Canvas and nonbrowser execution', () => {
    expect(createArtworkField({} as HTMLImageElement)).toBeNull()
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() {}, getImageData() { throw new Error('tainted') } }) }
    vi.stubGlobal('document', { createElement: () => canvas })
    expect(createArtworkField({} as HTMLImageElement)).toBeNull()
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)
    canvas.getContext = () => null as never
    expect(createArtworkField({} as HTMLImageElement)).toBeNull()
  })
})