import type { CSSProperties } from 'react'

export type RgbUnit = [number, number, number]

export type AppleAmbientPalette = {
  average: RgbUnit
  leftField: RgbUnit
  rightField: RgbUnit
  centerField: RgbUnit
  highlight: RgbUnit
  shadow: RgbUnit
  warmth: number
  brightness: number
  contrast: number
  colorSpace?: 'srgb' | 'p3'
}

// A neutral fallback must not tint monochrome artwork when decoding is unavailable.
export const DEFAULT_APPLE_AMBIENT_PALETTE: AppleAmbientPalette = {
  average: [0.28, 0.28, 0.28],
  leftField: [0.34, 0.34, 0.34],
  rightField: [0.24, 0.24, 0.24],
  centerField: [0.3, 0.3, 0.3],
  highlight: [0.46, 0.46, 0.46],
  shadow: [0.12, 0.12, 0.12],
  warmth: 0.5,
  brightness: 0.28,
  contrast: 0.12,
  colorSpace: 'srgb',
}

export const BACKGROUND_SCENE_SAMPLE_SIZE = 64
export const BACKGROUND_SCENE_CACHE_LIMIT = 48
const paletteCache = new Map<string, AppleAmbientPalette>()
const PALETTE_COLOR_FIELDS = ['average', 'leftField', 'rightField', 'centerField', 'highlight', 'shadow'] as const

// D65 RGB→XYZ→RGB matrices, combined once; sRGB and Display P3 share the transfer curve.
// https://www.w3.org/TR/css-color-4/#color-conversion-code
const SRGB_TO_P3 = [
  [0.8224619687143623, 0.1775380312856377, 0],
  [0.0331941988509618, 0.9668058011490382, 0],
  [0.0170826307211201, 0.0723974406639634, 0.9105199286149165],
]
const P3_TO_SRGB = [
  [1.2249401762805598, -0.2249401762805598, 0],
  [-0.0420569547096882, 1.0420569547096883, 0],
  [-0.0196375545903344, -0.0786360455506319, 1.0982736001409663],
]

/** Convert the previous scene once at a gamut change, before the per-frame linear-light blend. */
export function convertAppleAmbientPalette(palette: AppleAmbientPalette, targetSpace: 'srgb' | 'p3' = 'srgb'): AppleAmbientPalette {
  if ((palette.colorSpace ?? 'srgb') === targetSpace) return palette
  const matrix = targetSpace === 'p3' ? SRGB_TO_P3 : P3_TO_SRGB
  const converted = { ...palette, colorSpace: targetSpace }
  for (const field of PALETTE_COLOR_FIELDS) {
    const linear = palette[field].map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    converted[field] = matrix.map((row) => {
      // Clip only in the destination gamut; negative linear values must not enter pow().
      const value = clamp(row[0] * linear[0] + row[1] * linear[1] + row[2] * linear[2])
      return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
    }) as RgbUnit
  }
  return converted
}

export function getCachedAppleAmbientPalette(key: string) {
  const palette = paletteCache.get(key)
  if (palette) {
    paletteCache.delete(key)
    paletteCache.set(key, palette)
  }
  return palette
}

export function cacheAppleAmbientPalette(key: string, palette: AppleAmbientPalette) {
  if (!key) return
  paletteCache.delete(key)
  paletteCache.set(key, palette)
  if (paletteCache.size > BACKGROUND_SCENE_CACHE_LIMIT) {
    const oldest = paletteCache.keys().next().value
    if (oldest !== undefined) paletteCache.delete(oldest)
  }
}

export function analyzeAppleAmbientPalette(
  image: HTMLImageElement,
  colorSpace: 'srgb' | 'p3' = 'srgb',
): AppleAmbientPalette {
  if (typeof document === 'undefined') return DEFAULT_APPLE_AMBIENT_PALETTE
  const size = BACKGROUND_SCENE_SAMPLE_SIZE
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  try {
    const targetColorSpace = colorSpace === 'p3' ? 'display-p3' : 'srgb'
    let context: CanvasRenderingContext2D | null = null
    try { context = canvas.getContext('2d', { willReadFrequently: true, colorSpace: targetColorSpace }) } catch { /* Older browsers reject colorSpace. */ }
    context ??= canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return DEFAULT_APPLE_AMBIENT_PALETTE
    context.drawImage(image, 0, 0, size, size)
    let pixels: ImageData
    try { pixels = context.getImageData(0, 0, size, size, { colorSpace: targetColorSpace }) } catch {
      pixels = context.getImageData(0, 0, size, size)
    }
    return analyzeAppleAmbientPixels(pixels.data, size, size, pixels.colorSpace === 'display-p3' ? 'p3' : 'srgb')
  } catch {
    // Tainted/unsupported canvases retain a deterministic, neutral static fallback.
    return DEFAULT_APPLE_AMBIENT_PALETTE
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/** Analyze bounded RGBA8 samples once per artwork, never inside the animation loop. */
export function analyzeAppleAmbientPixels(
  data: ArrayLike<number>,
  width: number,
  height: number,
  colorSpace: 'srgb' | 'p3' = 'srgb',
): AppleAmbientPalette {
  const pixelCount = width * height
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0
    || !Number.isSafeInteger(pixelCount) || data.length < pixelCount * 4) return DEFAULT_APPLE_AMBIENT_PALETTE
  const average = accumulator()
  const left = accumulator()
  const right = accumulator()
  const center = accumulator()
  const highlight = accumulator()
  const shadow = accumulator()
  let brightness = 0
  let squaredBrightness = 0
  const samples = Math.min(pixelCount, BACKGROUND_SCENE_SAMPLE_SIZE ** 2)

  for (let sample = 0; sample < samples; sample += 1) {
    const pixel = Math.floor(sample * pixelCount / samples)
    const index = pixel * 4
    const alpha = clamp(data[index + 3] / 255)
    if (!(alpha > 0)) continue
    const color: RgbUnit = [clamp(data[index] / 255), clamp(data[index + 1] / 255), clamp(data[index + 2] / 255)]
    if (!color.every(Number.isFinite)) continue
    const nx = (pixel % width + 0.5) / width
    const ny = (Math.floor(pixel / width) + 0.5) / height
    const luma = unitLuma(color, colorSpace)
    addColor(average, color, alpha)
    addColor(left, color, alpha * (1 - nx) ** 2)
    addColor(right, color, alpha * nx ** 2)
    addColor(center, color, alpha * (0.12 + (1 - Math.abs(nx - 0.5) * 2) * (1 - Math.abs(ny - 0.5) * 2)))
    addColor(highlight, color, alpha * luma ** 3)
    addColor(shadow, color, alpha * (1 - luma) ** 3)
    brightness += luma * alpha
    squaredBrightness += luma * luma * alpha
  }

  if (average.weight <= 0) return DEFAULT_APPLE_AMBIENT_PALETTE
  const resolvedAverage = resolveColor(average, DEFAULT_APPLE_AMBIENT_PALETTE.average)
  const resolvedBrightness = brightness / average.weight
  const contrast = clamp(Math.sqrt(Math.max(0, squaredBrightness / average.weight - resolvedBrightness ** 2)) * 2)
  // Only neutral luminance variation is added; no preset warm/cool accent can leak into the artwork.
  return {
    average: resolvedAverage,
    leftField: softenColor(resolveColor(left, resolvedAverage), colorSpace, 0.98, 0.018 * (1 - resolvedBrightness)),
    rightField: softenColor(resolveColor(right, resolvedAverage), colorSpace, 0.98, 0.012 * (1 - resolvedBrightness)),
    centerField: softenColor(resolveColor(center, resolvedAverage), colorSpace, 0.99, 0),
    highlight: softenColor(resolveColor(highlight, resolvedAverage), colorSpace, 0.96, 0.07),
    shadow: softenColor(resolveColor(shadow, resolvedAverage), colorSpace, 0.96, -0.12),
    warmth: clamp(0.5 + (resolvedAverage[0] - resolvedAverage[2]) * 0.7),
    brightness: resolvedBrightness,
    contrast,
    colorSpace,
  }
}

export function appleAmbientPaletteStyle(palette: AppleAmbientPalette): CSSProperties {
  const css = (color: RgbUnit) => palette.colorSpace === 'p3'
    ? `color(display-p3 ${color.map((channel) => clamp(channel).toFixed(5)).join(' ')})`
    : `rgb(${color.map((channel) => Math.round(clamp(channel) * 255)).join(' ')})`
  return {
    '--apple-ambient-average': css(palette.average),
    '--apple-ambient-left': css(palette.leftField),
    '--apple-ambient-right': css(palette.rightField),
    '--apple-ambient-center': css(palette.centerField),
    '--apple-ambient-highlight': css(palette.highlight),
    '--apple-ambient-shadow': css(palette.shadow),
    '--apple-ambient-warmth': palette.warmth.toFixed(3),
    '--apple-ambient-brightness': palette.brightness.toFixed(3),
    '--apple-ambient-contrast': palette.contrast.toFixed(3),
  } as CSSProperties
}

type ColorAccumulator = { r: number; g: number; b: number; weight: number }

function accumulator(): ColorAccumulator {
  return { r: 0, g: 0, b: 0, weight: 0 }
}

function addColor(target: ColorAccumulator, color: RgbUnit, weight: number) {
  target.r += color[0] * weight
  target.g += color[1] * weight
  target.b += color[2] * weight
  target.weight += weight
}

function resolveColor(target: ColorAccumulator, fallback: RgbUnit): RgbUnit {
  return target.weight > 0
    ? [clamp(target.r / target.weight), clamp(target.g / target.weight), clamp(target.b / target.weight)]
    : fallback
}

function softenColor(color: RgbUnit, colorSpace: 'srgb' | 'p3', saturation: number, brightnessShift: number): RgbUnit {
  const gray = unitLuma(color, colorSpace)
  return color.map((channel) => {
    const softened = gray + (channel - gray) * saturation
    return clamp(brightnessShift >= 0 ? softened + (1 - softened) * brightnessShift : softened * (1 + brightnessShift))
  }) as RgbUnit
}

function unitLuma(color: RgbUnit, colorSpace: 'srgb' | 'p3') {
  return colorSpace === 'p3'
    ? color[0] * 0.228975 + color[1] * 0.691739 + color[2] * 0.079286
    : color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}