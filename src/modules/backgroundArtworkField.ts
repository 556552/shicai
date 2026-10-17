import type { AppleAmbientPalette, RgbUnit } from './backgroundScene'
import { packLab, rgbToLab } from './backgroundPerceptualColor'

export const ARTWORK_FIELD_SIZE = 16
const SAMPLE_SIZE = 64
const BLUR_RADIUS = 6

export type ArtworkField = {
  pixels: Uint8Array
  size: typeof ARTWORK_FIELD_SIZE
  // 纹理与 palette 使用统一 OKLab；colorSpace 只记录来源，不改变纹理的解释。
  colorSpace: 'srgb' | 'p3'
  palette?: Pick<AppleAmbientPalette, 'average' | 'leftField' | 'rightField' | 'centerField' | 'highlight' | 'shadow'>
}

/** 感知场与输出色域无关，跨色域切图无需重复转换或提前裁切来源颜色。 */
export function convertArtworkField(field: ArtworkField, targetSpace: 'srgb' | 'p3'): ArtworkField {
  return field.colorSpace === targetSpace ? field : { ...field, colorSpace: targetSpace }
}

/** 每张图只生成一次小色纹理；不保留原图或 Canvas，也不在动画循环里做模糊。 */
export function createArtworkField(image: HTMLImageElement, colorSpace: 'srgb' | 'p3' = 'srgb'): ArtworkField | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SAMPLE_SIZE
  try {
    const targetSpace = colorSpace === 'p3' ? 'display-p3' : 'srgb'
    let context: CanvasRenderingContext2D | null = null
    try { context = canvas.getContext('2d', { willReadFrequently: true, colorSpace: targetSpace }) } catch { /* 兼容旧 WebKit。 */ }
    context ??= canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
    let data: ImageData
    try { data = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE, { colorSpace: targetSpace }) } catch {
      data = context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
    }
    return artworkFieldFromPixels(data.data, SAMPLE_SIZE, SAMPLE_SIZE, data.colorSpace === 'display-p3' ? 'p3' : 'srgb')
  } catch {
    // 跨域污染、解码失败或 Canvas 不可用时由调用方保留已有色场回退。
    return null
  } finally {
    canvas.width = canvas.height = 0
  }
}

/** 感知颜色预乘 alpha 后低通：保留大色块，消除文字细节和透明像素的脏 RGB。 */
export function artworkFieldFromPixels(
  data: ArrayLike<number>, width: number, height: number, colorSpace: 'srgb' | 'p3' = 'srgb',
): ArtworkField | null {
  const count = width * height
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0
    || !Number.isSafeInteger(count) || data.length < count * 4) return null
  const samples = new Float32Array(SAMPLE_SIZE * SAMPLE_SIZE * 4)
  const average = [0, 0, 0, 0]
  const fields = Array.from({ length: 6 }, () => [0, 0, 0, 0])
  for (let y = 0; y < SAMPLE_SIZE; y += 1) {
    const sourceY = Math.min(height - 1, Math.floor((y + 0.5) * height / SAMPLE_SIZE))
    for (let x = 0; x < SAMPLE_SIZE; x += 1) {
      const sourceX = Math.min(width - 1, Math.floor((x + 0.5) * width / SAMPLE_SIZE))
      const source = (sourceY * width + sourceX) * 4
      const alpha = data[source + 3] / 255
      if (!Number.isFinite(alpha) || alpha <= 0) continue
      const channels = [data[source], data[source + 1], data[source + 2]]
      if (!channels.every(Number.isFinite)) continue
      const offset = (y * SAMPLE_SIZE + x) * 4
      const weight = Math.min(1, alpha)
      const lab = rgbToLab(channels.map((channel) => clamp(channel / 255)) as RgbUnit, colorSpace)
      const nx = (x + 0.5) / SAMPLE_SIZE
      const ny = (y + 0.5) / SAMPLE_SIZE
      const weights = [1, (1 - nx) ** 2, nx ** 2,
        0.12 + (1 - Math.abs(nx - 0.5) * 2) * (1 - Math.abs(ny - 0.5) * 2), lab[0] ** 3, (1 - lab[0]) ** 3]
      for (let channel = 0; channel < 3; channel += 1) {
        samples[offset + channel] = lab[channel] * weight
        average[channel] += lab[channel] * weight
      }
      for (let field = 0; field < fields.length; field += 1) {
        const contribution = weight * weights[field]
        for (let channel = 0; channel < 3; channel += 1) fields[field][channel] += lab[channel] * contribution
        fields[field][3] += contribution
      }
      samples[offset + 3] = weight
      average[3] += weight
    }
  }
  if (average[3] <= 0) return null
  const scratch = new Float32Array(samples.length)
  // 两轮可分离 13 像素 box 的 σ≈5.29；去掉文字细节同时保留图像的大块空间明暗。
  for (let pass = 0; pass < 2; pass += 1) {
    blurAxis(samples, scratch, true)
    blurAxis(scratch, samples, false)
  }
  const pixels = new Uint8Array(ARTWORK_FIELD_SIZE * ARTWORK_FIELD_SIZE * 4)
  const step = SAMPLE_SIZE / ARTWORK_FIELD_SIZE
  for (let y = 0; y < ARTWORK_FIELD_SIZE; y += 1) {
    for (let x = 0; x < ARTWORK_FIELD_SIZE; x += 1) {
      const color = [0, 0, 0, 0]
      for (let sy = 0; sy < step; sy += 1) {
        for (let sx = 0; sx < step; sx += 1) {
          const source = ((y * step + sy) * SAMPLE_SIZE + x * step + sx) * 4
          for (let channel = 0; channel < 4; channel += 1) color[channel] += samples[source + channel]
        }
      }
      const target = (y * ARTWORK_FIELD_SIZE + x) * 4
      const lab = [0, 1, 2].map((channel) => color[3] > 1e-6
        ? color[channel] / color[3] : average[channel] / average[3]) as RgbUnit
      // RGBA8 的中性 a/b 固定编码为 128，双线性采样后仍是精确灰阶。
      const encoded = packLab(lab)
      for (let channel = 0; channel < 3; channel += 1) pixels[target + channel] = Math.round(encoded[channel] * 255)
      pixels[target + 3] = 255
    }
  }
  const colors = fields.map((field) => [0, 1, 2].map((channel) =>
    field[3] > 1e-8 ? field[channel] / field[3] : average[channel] / average[3]) as RgbUnit)
  const [mean, leftField, rightField, centerField, highlight, shadow] = colors
  return { pixels, size: ARTWORK_FIELD_SIZE, colorSpace,
    palette: { average: mean, leftField, rightField, centerField, highlight, shadow } }
}

function blurAxis(source: Float32Array, target: Float32Array, horizontal: boolean) {
  const diameter = BLUR_RADIUS * 2 + 1
  for (let line = 0; line < SAMPLE_SIZE; line += 1) {
    const sums = [0, 0, 0, 0]
    const index = (position: number) => {
      const p = Math.max(0, Math.min(SAMPLE_SIZE - 1, position))
      return (horizontal ? line * SAMPLE_SIZE + p : p * SAMPLE_SIZE + line) * 4
    }
    for (let position = -BLUR_RADIUS; position <= BLUR_RADIUS; position += 1) {
      const offset = index(position)
      for (let channel = 0; channel < 4; channel += 1) sums[channel] += source[offset + channel]
    }
    for (let position = 0; position < SAMPLE_SIZE; position += 1) {
      const offset = index(position)
      const remove = index(position - BLUR_RADIUS)
      const add = index(position + BLUR_RADIUS + 1)
      for (let channel = 0; channel < 4; channel += 1) {
        target[offset + channel] = sums[channel] / diameter
        sums[channel] += source[add + channel] - source[remove + channel]
      }
    }
  }
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}