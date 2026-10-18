import type { AppleAmbientPalette, RgbUnit } from './backgroundScene'
import { rgbToLab } from './backgroundPerceptualColor'

export const ARTWORK_FIELD_SIZE = 16
const SAMPLE_SIZE = 64
const BLUR_RADIUS = 6

export type ArtworkFieldStatistics = {
  rawLStd: number
  softLStd: number
  softCenterLStd: number
  rawABStd: number
  softABStd: number
  softCenterABStd: number
}

export type ArtworkFieldEncoding = { scale: RgbUnit; offset: RgbUnit }
// 兼容既有 canonical RGBA8 字段；新色场按每张图的实际范围量化。
export const DEFAULT_ARTWORK_ENCODING: ArtworkFieldEncoding = {
  scale: [1, 0.8, 0.8], offset: [0, -128 / 255 * 0.8, -128 / 255 * 0.8],
}

export type ArtworkField = {
  pixels: Uint8Array
  size: typeof ARTWORK_FIELD_SIZE
  // 纹理与 palette 使用统一 OKLab；colorSpace 只记录来源，不改变纹理的解释。
  colorSpace: 'srgb' | 'p3'
  encoding?: ArtworkFieldEncoding
  palette?: Pick<AppleAmbientPalette, 'average' | 'leftField' | 'rightField' | 'centerField' | 'highlight' | 'shadow'>
  statistics?: ArtworkFieldStatistics
  targetLStd?: number
  targetABStd?: number
}

/** 感知场与输出色域无关，跨色域切图无需重复转换或提前裁切来源颜色。 */
export function convertArtworkField(field: ArtworkField, targetSpace: 'srgb' | 'p3'): ArtworkField {
  return field.colorSpace === targetSpace ? field : { ...field, colorSpace: targetSpace }
}

/** 每图只量化一次 16² 浮点 Lab；固定纹理大小，同时保留低反差色块的精度。 */
export function encodeArtworkField(samples: ArrayLike<number>, colorSpace: 'srgb' | 'p3' = 'srgb'): ArtworkField {
  const count = ARTWORK_FIELD_SIZE * ARTWORK_FIELD_SIZE
  if (samples.length < count * 3) throw new RangeError('Incomplete artwork Lab samples')
  const offset: RgbUnit = [Infinity, Infinity, Infinity]
  const maximum: RgbUnit = [-Infinity, -Infinity, -Infinity]
  for (let index = 0; index < count * 3; index += 1) {
    const value = samples[index]
    if (!Number.isFinite(value)) throw new RangeError('Nonfinite artwork Lab sample')
    const channel = index % 3
    offset[channel] = Math.min(offset[channel], value)
    maximum[channel] = Math.max(maximum[channel], value)
  }
  const scale = maximum.map((value, channel) => {
    // RGB→Lab 矩阵会留下极小灰阶误差；保留精确中性，不将数值噪声铺满整个码域。
    if (channel && Math.max(Math.abs(value), Math.abs(offset[channel])) < 1e-6) {
      offset[channel] = 0
      return 0
    }
    return Math.max(0, value - offset[channel])
  }) as RgbUnit
  const pixels = new Uint8Array(count * 4)
  for (let index = 0; index < count; index += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      pixels[index * 4 + channel] = scale[channel] > 0
        ? Math.round(clamp((samples[index * 3 + channel] - offset[channel]) / scale[channel]) * 255)
        : channel ? 128 : 0
    }
    pixels[index * 4 + 3] = 255
  }
  return { pixels, size: ARTWORK_FIELD_SIZE, colorSpace, encoding: { scale, offset } }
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
  let rawSquaredL = 0
  let rawSquaredAB = 0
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
      rawSquaredL += lab[0] * lab[0] * weight
      rawSquaredAB += (lab[1] * lab[1] + lab[2] * lab[2]) * weight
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
  // 换图时统计大块明暗保留率；透明区按模糊后的覆盖率加权，不放大不可见边缘的颜色。
  const softMoments = [0, 0, 0]
  const centerMoments = [0, 0, 0]
  const softABMoments = [0, 0, 0, 0]
  const centerABMoments = [0, 0, 0, 0]
  for (let y = 0; y < SAMPLE_SIZE; y += 1) {
    const ny = (y + 0.5) / SAMPLE_SIZE
    for (let x = 0; x < SAMPLE_SIZE; x += 1) {
      const offset = (y * SAMPLE_SIZE + x) * 4
      const alpha = samples[offset + 3]
      if (!(alpha > 1e-6)) continue
      const lightness = samples[offset] / alpha
      const nx = (x + 0.5) / SAMPLE_SIZE
      const centerWeight = 0.12 + (1 - Math.abs(nx - 0.5) * 2) * (1 - Math.abs(ny - 0.5) * 2)
      addMoment(softMoments, lightness, alpha)
      addMoment(centerMoments, lightness, alpha * centerWeight)
      const a = samples[offset + 1] / alpha
      const b = samples[offset + 2] / alpha
      addABMoment(softABMoments, a, b, alpha)
      addABMoment(centerABMoments, a, b, alpha * centerWeight)
    }
  }
  const statistics = {
    rawLStd: momentStd([average[0], rawSquaredL, average[3]]),
    softLStd: momentStd(softMoments),
    softCenterLStd: momentStd(centerMoments),
    rawABStd: abMomentStd([average[1], average[2], rawSquaredAB, average[3]]),
    softABStd: abMomentStd(softABMoments),
    softCenterABStd: abMomentStd(centerABMoments),
  }
  // 相干的大色块贡献空间幅度；细碎文字/纹理的原始反差不会直接放大到背景。
  const targetLStd = statistics.rawLStd > 1e-6
    ? 0.44 * statistics.softCenterLStd * Math.min(1, statistics.softLStd / statistics.rawLStd) : 0
  // 空间色度由同一标量控制 a/b 偏离均值的幅度，不注入色偏，也不改变颜色方向。
  const targetABStd = statistics.rawABStd > 1e-6 ? 0.59 * statistics.softCenterABStd : 0
  const colorsToEncode = new Float64Array(ARTWORK_FIELD_SIZE * ARTWORK_FIELD_SIZE * 3)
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
      const target = (y * ARTWORK_FIELD_SIZE + x) * 3
      const lab = [0, 1, 2].map((channel) => color[3] > 1e-6
        ? color[channel] / color[3] : average[channel] / average[3]) as RgbUnit
      colorsToEncode.set(lab, target)
    }
  }
  const colors = fields.map((field) => [0, 1, 2].map((channel) =>
    field[3] > 1e-8 ? field[channel] / field[3] : average[channel] / average[3]) as RgbUnit)
  const [mean, leftField, rightField, centerField, highlight, shadow] = colors
  return { ...encodeArtworkField(colorsToEncode, colorSpace), statistics, targetLStd, targetABStd,
    palette: { average: mean, leftField, rightField, centerField, highlight, shadow } }
}


export type ArtworkFieldMeasurement = { meanL: number; varianceL: number; lStd: number; samples: number }

/** 与 shader 的 16 格 smoothstep 坐标和线性采样一致，供换图时估算实际变形场的空间幅度。 */
export function sampleArtworkL(field: ArtworkField, u: number, v: number): number {
  return sampleArtwork(field, u, v)
}

/** 同一次坐标计算读取 canonical L/a/b；调用方复用 out，估算过程不逐点分配数组。 */
export function sampleArtworkLab(field: ArtworkField, u: number, v: number, out: Float64Array | Float32Array) {
  sampleArtwork(field, u, v, out)
  return out
}

function sampleArtwork(field: ArtworkField, u: number, v: number, out?: Float64Array | Float32Array): number {
  const size = field.size
  if (!Number.isFinite(u) || !Number.isFinite(v) || field.pixels.length < size * size * 4) {
    if (out) out[0] = out[1] = out[2] = 0
    return 0
  }
  const x = clamp(u) * size - 0.5
  const y = clamp(v) * size - 0.5
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const x0 = Math.max(0, Math.min(size - 1, ix))
  const x1 = Math.max(0, Math.min(size - 1, ix + 1))
  const y0 = Math.max(0, Math.min(size - 1, iy)) * size
  const y1 = Math.max(0, Math.min(size - 1, iy + 1)) * size
  for (let channel = 0; channel < (out ? 3 : 1); channel += 1) {
    const top = field.pixels[(y0 + x0) * 4 + channel] * (1 - sx) + field.pixels[(y0 + x1) * 4 + channel] * sx
    const bottom = field.pixels[(y1 + x0) * 4 + channel] * (1 - sx) + field.pixels[(y1 + x1) * 4 + channel] * sx
    const encoded = (top * (1 - sy) + bottom * sy) / 255
    const encoding = field.encoding ?? DEFAULT_ARTWORK_ENCODING
    const value = encoded * encoding.scale[channel] + encoding.offset[channel]
    if (!out) return value
    out[channel] = value
  }
  return out?.[0] ?? 0
}

/**
 * 每个相位单独测量后再汇总 lStd，不将各相位均值漂移误算为空间反差。
 * project 可闭包复用最终运动公式，并在返回前完成两个来源坐标的混合，保留二者协方差。
 */
export function measureArtworkField(
  field: ArtworkField,
  project: (u: number, v: number, index: number) => number = (u, v) => sampleArtworkL(field, u, v),
  columns = 16,
  rows = 12,
): ArtworkFieldMeasurement {
  const width = Math.max(1, Math.min(64, Math.floor(Number.isFinite(columns) ? columns : 16)))
  const height = Math.max(1, Math.min(64, Math.floor(Number.isFinite(rows) ? rows : 12)))
  const moments = [0, 0, 0]
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const lightness = project((x + 0.5) / width, (y + 0.5) / height, y * width + x)
      if (Number.isFinite(lightness)) addMoment(moments, lightness, 1)
    }
  }
  const lStd = momentStd(moments)
  return { meanL: moments[2] ? moments[0] / moments[2] : 0, varianceL: lStd * lStd, lStd, samples: moments[2] }
}

function addMoment(target: number[], value: number, weight: number) {
  target[0] += value * weight
  target[1] += value * value * weight
  target[2] += weight
}


function addABMoment(target: number[], a: number, b: number, weight: number) {
  target[0] += a * weight
  target[1] += b * weight
  target[2] += (a * a + b * b) * weight
  target[3] += weight
}

function abMomentStd([sumA, sumB, squared, weight]: number[]) {
  return weight > 0 ? Math.sqrt(Math.max(0, squared / weight - (sumA / weight) ** 2 - (sumB / weight) ** 2)) : 0
}

function momentStd([sum, squared, weight]: number[]) {
  return weight > 0 ? Math.sqrt(Math.max(0, squared / weight - (sum / weight) ** 2)) : 0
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