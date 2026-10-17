import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeAppleAmbientPalette,
  analyzeAppleAmbientPixels,
  appleAmbientPaletteStyle,
  BACKGROUND_SCENE_CACHE_LIMIT,
  BACKGROUND_SCENE_SAMPLE_SIZE,
  cacheAppleAmbientPalette,
  convertAppleAmbientPalette,
  DEFAULT_APPLE_AMBIENT_PALETTE,
  getCachedAppleAmbientPalette,
  type AppleAmbientPalette,
  type RgbUnit,
} from './backgroundScene'

const colors = (palette: AppleAmbientPalette) => [
  palette.average, palette.leftField, palette.rightField, palette.centerField, palette.highlight, palette.shadow,
]

function solid(red: number, green = red, blue = red, alpha = 255) {
  return new Uint8ClampedArray(Array.from({ length: 64 }, () => [red, green, blue, alpha]).flat())
}

afterEach(() => vi.unstubAllGlobals())

describe('artwork background scenes', () => {
  it.each([0, 12, 64, 128, 220, 255])('preserves neutral artwork without adding warm or blue accents (%i)', (gray) => {
    const palette = analyzeAppleAmbientPixels(solid(gray), 8, 8)
    for (const color of colors(palette)) {
      expect(color[0]).toBeCloseTo(color[1], 12)
      expect(color[1]).toBeCloseTo(color[2], 12)
    }
    expect(palette.average[0]).toBeCloseTo(gray / 255, 12)
    expect(palette.brightness).toBeCloseTo(gray / 255, 12)
    expect(palette.warmth).toBeCloseTo(0.5, 12)
    expect(palette.contrast).toBeCloseTo(0, 6)
  })

  it('keeps saturated artwork in its source hue family', () => {
    for (const primary of [[255, 0, 0], [0, 255, 0], [0, 0, 255]] as RgbUnit[]) {
      const palette = analyzeAppleAmbientPixels(solid(...primary), 8, 8)
      const dominant = primary.indexOf(255)
      expect(palette.average).toEqual(primary.map((channel) => channel / 255))
      for (const color of colors(palette)) {
        const otherChannels = color.filter((_, channel) => channel !== dominant)
        expect(color[dominant]).toBeGreaterThan(Math.max(...otherChannels))
      }
    }
  })

  it('retains the horizontal color structure instead of collapsing all fields to the average', () => {
    const data = new Uint8ClampedArray(Array.from({ length: 64 }, (_, pixel) => pixel % 8 < 4
      ? [240, 40, 20, 255]
      : [10, 30, 230, 255]).flat())
    const palette = analyzeAppleAmbientPixels(data, 8, 8)
    expect(palette.leftField[0] - palette.leftField[2]).toBeGreaterThan(0.45)
    expect(palette.rightField[2] - palette.rightField[0]).toBeGreaterThan(0.45)
    expect(palette.average[0]).toBeCloseTo(125 / 255)
    expect(palette.average[2]).toBeCloseTo(125 / 255)
  })

  it('weights semi-transparent pixels continuously and excludes fully transparent RGB payloads', () => {
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 128, 0, 255, 0, 0])
    const palette = analyzeAppleAmbientPixels(data, 3, 1)
    expect(palette.average[0]).toBeCloseTo(255 / 383)
    expect(palette.average[1]).toBe(0)
    expect(palette.average[2]).toBeCloseTo(128 / 383)
    expect(analyzeAppleAmbientPixels(solid(255, 20, 10, 0), 8, 8)).toBe(DEFAULT_APPLE_AMBIENT_PALETTE)
  })

  it('measures scene contrast as variation rather than mistaking pure black/white for high contrast', () => {
    const data = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
    const palette = analyzeAppleAmbientPixels(data, 2, 1)
    expect(palette.brightness).toBeCloseTo(0.5)
    expect(palette.contrast).toBeCloseTo(1)
    expect(analyzeAppleAmbientPixels(solid(0), 8, 8).contrast).toBe(0)
    expect(analyzeAppleAmbientPixels(solid(255), 8, 8).contrast).toBe(0)
  })

  it('keeps every channel finite and bounded across extreme, sparse, and high-contrast inputs', () => {
    for (const data of [solid(0), solid(255), solid(255, 0, 0, 1), solid(0, 0, 255)]) {
      const palette = analyzeAppleAmbientPixels(data, 8, 8)
      for (const value of [...colors(palette).flat(), palette.brightness, palette.contrast, palette.warmth]) {
        expect(Number.isFinite(value)).toBe(true)
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(1)
      }
    }
  })

  it('bounds analysis work even when a caller passes a very tall full-resolution pixel buffer', () => {
    let channelReads = 0
    const data = new Proxy({ length: 400_000 }, {
      get(target, property) {
        if (property === 'length') return target.length
        channelReads += 1
        return Number(property) % 4 === 3 ? 255 : 128
      },
    }) as ArrayLike<number>
    const palette = analyzeAppleAmbientPixels(data, 1, 100_000)
    expect(palette.average[0]).toBeCloseTo(128 / 255)
    expect(channelReads).toBe(BACKGROUND_SCENE_SAMPLE_SIZE ** 2 * 4)
  })

  it.each([[0, 1], [1, 0], [-1, 1], [1.5, 2], [Infinity, 1], [100, 100]])('falls back for invalid/incomplete dimensions %j × %j', (width, height) => {
    expect(analyzeAppleAmbientPixels(solid(128), width, height)).toBe(DEFAULT_APPLE_AMBIENT_PALETTE)
  })

  it('uses matching color-space coordinates for Canvas samples and static CSS', () => {
    const getImageData = vi.fn(() => ({
      data: new Uint8ClampedArray(Array.from({ length: 64 * 64 }, () => [120, 80, 40, 255]).flat()),
      colorSpace: 'display-p3',
    }))
    const context = { drawImage: vi.fn(), getImageData }
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => context) }
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) })
    const image = {} as HTMLImageElement
    const palette = analyzeAppleAmbientPalette(image, 'p3')
    expect(context.drawImage).toHaveBeenCalledWith(image, 0, 0, 64, 64)
    expect(getImageData).toHaveBeenCalledWith(0, 0, 64, 64, { colorSpace: 'display-p3' })
    expect(palette.colorSpace).toBe('p3')
    expect(appleAmbientPaletteStyle(palette)).toMatchObject({
      '--apple-ambient-average': 'color(display-p3 0.47059 0.31373 0.15686)',
    })
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)
  })

  it('returns a neutral fallback and releases the analysis canvas when cross-origin readback fails', () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => {}, getImageData: () => { throw new Error('tainted canvas') } }),
    }
    vi.stubGlobal('document', { createElement: () => canvas })
    expect(analyzeAppleAmbientPalette({} as HTMLImageElement)).toBe(DEFAULT_APPLE_AMBIENT_PALETTE)
    expect(canvas.width).toBe(0)
    expect(canvas.height).toBe(0)
  })

  it('keeps artwork analysis available when an older browser rejects color-space options', () => {
    const pixels = new Uint8ClampedArray(Array.from({ length: 64 * 64 }, () => [64, 64, 64, 255]).flat())
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn().mockImplementationOnce(() => { throw new Error('unsupported colorSpace') })
        .mockReturnValue({ data: pixels, colorSpace: 'srgb' }),
    }
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockImplementationOnce(() => { throw new Error('unsupported colorSpace') }).mockReturnValue(context),
    }
    vi.stubGlobal('document', { createElement: () => canvas })
    const palette = analyzeAppleAmbientPalette({} as HTMLImageElement, 'p3')
    expect(palette.colorSpace).toBe('srgb')
    expect(palette.average[0]).toBeCloseTo(64 / 255)
    expect(context.getImageData).toHaveBeenLastCalledWith(0, 0, 64, 64)
  })

  it('converts sRGB primaries to Display P3 coordinates before blending palettes', () => {
    const palette = analyzeAppleAmbientPixels(solid(255, 0, 0), 8, 8)
    const converted = convertAppleAmbientPalette(palette, 'p3')
    expect(converted.colorSpace).toBe('p3')
    expect(converted.average[0]).toBeCloseTo(0.91748756, 7)
    expect(converted.average[1]).toBeCloseTo(0.20028681, 7)
    expect(converted.average[2]).toBeCloseTo(0.13856059, 7)
    expect(palette.average).toEqual([1, 0, 0])
    expect(convertAppleAmbientPalette(palette, 'srgb')).toBe(palette)
  })

  it('round-trips in-gamut colors and keeps neutral fields neutral in both gamuts', () => {
    for (const source of [solid(0), solid(128), solid(255), solid(40, 110, 190), solid(240, 10, 60)]) {
      const original = analyzeAppleAmbientPixels(source, 8, 8)
      const restored = convertAppleAmbientPalette(convertAppleAmbientPalette(original, 'p3'), 'srgb')
      colors(original).forEach((color, field) => color.forEach((channel, index) => {
        expect(colors(restored)[field][index]).toBeCloseTo(channel, 6)
      }))
    }
  })

  it('clips out-of-sRGB P3 colors to finite destination channels', () => {
    const original = analyzeAppleAmbientPixels(solid(255, 0, 0), 8, 8, 'p3')
    const converted = convertAppleAmbientPalette(original, 'srgb')
    expect(converted.average[0]).toBeCloseTo(1, 12)
    expect(converted.average.slice(1)).toEqual([0, 0])
    expect(colors(converted).flat().every((channel) => Number.isFinite(channel) && channel >= 0 && channel <= 1)).toBe(true)
  })

  it('renders sRGB CSS and stays usable without a browser document', () => {
    const palette = analyzeAppleAmbientPixels(solid(128), 8, 8)
    expect(appleAmbientPaletteStyle(palette)).toMatchObject({
      '--apple-ambient-average': 'rgb(128 128 128)',
      '--apple-ambient-warmth': '0.500',
    })
    expect(analyzeAppleAmbientPalette({} as HTMLImageElement)).toBe(DEFAULT_APPLE_AMBIENT_PALETTE)
  })

  it('maintains a strictly bounded LRU of palette data', () => {
    for (let index = 0; index < BACKGROUND_SCENE_CACHE_LIMIT; index += 1) {
      cacheAppleAmbientPalette(`scene-cache:${index}`, DEFAULT_APPLE_AMBIENT_PALETTE)
    }
    expect(getCachedAppleAmbientPalette('scene-cache:0')).toBe(DEFAULT_APPLE_AMBIENT_PALETTE)
    cacheAppleAmbientPalette('scene-cache:new', DEFAULT_APPLE_AMBIENT_PALETTE)
    expect(getCachedAppleAmbientPalette('scene-cache:1')).toBeUndefined()
    expect(getCachedAppleAmbientPalette('scene-cache:0')).toBe(DEFAULT_APPLE_AMBIENT_PALETTE)
    expect(getCachedAppleAmbientPalette('scene-cache:new')).toBe(DEFAULT_APPLE_AMBIENT_PALETTE)
  })
})