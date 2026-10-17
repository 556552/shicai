import { afterEach, describe, expect, it, vi } from 'vitest'
import { ARTWORK_FIELD_SIZE, artworkFieldFromPixels, convertArtworkField, createArtworkField } from './backgroundArtworkField'

function imagePixels(pixel: (x: number, y: number) => number[], width = 64, height = 64) {
  return new Uint8ClampedArray(Array.from({ length: width * height }, (_, i) => pixel(i % width, Math.floor(i / width))).flat())
}

function colorAt(pixels: Uint8Array, x: number, y: number) {
  return [...pixels.slice((y * ARTWORK_FIELD_SIZE + x) * 4, (y * ARTWORK_FIELD_SIZE + x) * 4 + 4)]
}

afterEach(() => vi.unstubAllGlobals())

describe('bounded artwork color fields', () => {
  it.each([0, 1, 8, 40, 128, 255])('preserves neutral source values and near-black precision (%i)', (gray) => {
    const field = artworkFieldFromPixels(imagePixels(() => [gray, gray, gray, 255]), 64, 64)!
    expect(field.size).toBe(16)
    expect(field.pixels.length).toBe(16 * 16 * 4)
    for (let i = 0; i < field.pixels.length; i += 4) {
      expect([...field.pixels.slice(i, i + 4)]).toEqual([gray, gray, gray, 255])
    }
  })

  it('preserves the source spatial color structure while softening sharp boundaries', () => {
    const field = artworkFieldFromPixels(imagePixels((x) => x < 32 ? [240, 30, 10, 255] : [10, 30, 230, 255]), 64, 64)!
    expect(colorAt(field.pixels, 1, 8)).toEqual([240, 30, 10, 255])
    expect(colorAt(field.pixels, 14, 8)).toEqual([10, 30, 230, 255])
    const boundary = colorAt(field.pixels, 7, 8)
    expect(boundary[0]).toBeGreaterThan(140)
    expect(boundary[2]).toBeGreaterThan(80)
    expect(boundary[0]).toBeLessThan(240)
    expect(boundary[2]).toBeLessThan(230)
  })

  it('filters in linear light rather than darkening black and white mixtures', () => {
    const field = artworkFieldFromPixels(imagePixels((x, y) => {
      const value = (x + y) % 2 ? 255 : 0
      return [value, value, value, 255]
    }), 64, 64)!
    const center = colorAt(field.pixels, 8, 8)
    expect(center[0]).toBeGreaterThanOrEqual(187)
    expect(center[0]).toBeLessThanOrEqual(189)
    expect(center[1]).toBe(center[0])
    expect(center[2]).toBe(center[0])
  })

  it('removes thin white source details without erasing broad brightness regions', () => {
    const field = artworkFieldFromPixels(imagePixels((x) => {
      const value = x === 16 || x === 48 ? 255 : x < 32 ? 25 : 95
      return [value, value, value, 255]
    }), 64, 64)!
    const row = Array.from({ length: 16 }, (_, x) => colorAt(field.pixels, x, 8)[0])
    expect(Math.max(...row)).toBeLessThan(130)
    expect(row[13] - row[2]).toBeGreaterThan(35)
    expect(Math.max(...row.slice(1).map((value, i) => Math.abs(value - row[i])))).toBeLessThan(35)
  })

  it('ignores transparent dirty RGB, avoids dark alpha fringes, and fills empty areas from visible colors', () => {
    const field = artworkFieldFromPixels(imagePixels((x) => x < 8 ? [210, 40, 20, 64] : [0, 255, 255, 0]), 64, 64)!
    for (const x of [0, 3, 8, 15]) expect(colorAt(field.pixels, x, 8)).toEqual([210, 40, 20, 255])
    expect(artworkFieldFromPixels(imagePixels(() => [255, 0, 255, 0]), 64, 64)).toBeNull()
  })

  it('weights partial alpha before normalizing color and preserves the source gamut tag', () => {
    const field = artworkFieldFromPixels(imagePixels((x, y) => (x + y) % 2 ? [255, 0, 0, 255] : [0, 0, 255, 128]), 64, 64, 'p3')!
    expect(field.colorSpace).toBe('p3')
    const center = colorAt(field.pixels, 8, 8)
    expect(center[0]).toBeGreaterThan(center[2])
    expect(center[0]).toBeGreaterThan(210)
    expect(center[1]).toBe(0)
    expect(center[2]).toBeGreaterThan(150)
  })

  it('converts encoded source coordinates once for a cross-gamut transition', () => {
    const source = artworkFieldFromPixels(imagePixels(() => [255, 0, 0, 255]), 64, 64)!
    expect(convertArtworkField(source, 'srgb')).toBe(source)
    const converted = convertArtworkField(source, 'p3')
    expect(converted.colorSpace).toBe('p3')
    expect(colorAt(converted.pixels, 8, 8)).toEqual([234, 51, 35, 255])
    expect(colorAt(source.pixels, 8, 8)).toEqual([255, 0, 0, 255])
  })

  it('keeps grayscale neutral and bounds roundtrip quantization in the destination gamut', () => {
    for (const color of [[0, 0, 0, 255], [8, 8, 8, 255], [128, 128, 128, 255], [255, 255, 255, 255], [40, 110, 190, 255]]) {
      const source = artworkFieldFromPixels(imagePixels(() => color), 64, 64)!
      const converted = convertArtworkField(source, 'p3')
      const restored = convertArtworkField(converted, 'srgb')
      color.slice(0, 3).forEach((channel, index) => expect(Math.abs(restored.pixels[index] - channel)).toBeLessThanOrEqual(1))
      if (color[0] === color[1] && color[1] === color[2]) {
        expect(converted.pixels[0]).toBe(converted.pixels[1])
        expect(converted.pixels[1]).toBe(converted.pixels[2])
      }
    }
    const outOfGamut = artworkFieldFromPixels(imagePixels(() => [255, 0, 0, 255]), 64, 64, 'p3')!
    expect(colorAt(convertArtworkField(outOfGamut, 'srgb').pixels, 8, 8)).toEqual([255, 0, 0, 255])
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
    expect(colorAt(field.pixels, 8, 8)).toEqual([64, 64, 64, 255])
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
    expect(colorAt(field.pixels, 8, 8)).toEqual([75, 75, 75, 255])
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