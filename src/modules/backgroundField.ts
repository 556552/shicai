import { ARTWORK_FIELD_SIZE, encodeArtworkField, sampleArtworkLab, type ArtworkField } from './backgroundArtworkField'
import type { ArtworkProfile } from './backgroundMotion'
import type { AppleAmbientPalette, RgbUnit } from './backgroundScene'

export type CalibratedBackgroundField = {
  artwork?: ArtworkField
  scale: RgbUnit
  fallback: readonly RgbUnit[]
  bias: RgbUnit
  anchor: RgbUnit
  hasFallback: boolean
}

const FALLBACK_COLORS = ['leftField', 'rightField', 'centerField', 'average'] as const

/** D = scale × artwork + 四个共享 Gaussian 基函数 + bias；锚点在非线性显示变换前独立插值。 */
export function createBackgroundField(artwork: ArtworkField | undefined, palette: AppleAmbientPalette, profile: ArtworkProfile): CalibratedBackgroundField {
  const gain = [profile.gain[0], profile.gain[1], profile.gain[1]]
  const fallback = FALLBACK_COLORS.map((key) => palette[key].map((value, channel) => artwork ? 0 : value * gain[channel]) as RgbUnit)
  return {
    artwork,
    scale: artwork ? gain as RgbUnit : [0, 0, 0],
    fallback,
    bias: palette.average.map((value, channel) => -(value + profile.offset[channel]) * gain[channel]) as RgbUnit,
    anchor: mixColor(palette.average, palette.centerField, 0.75),
    hasFallback: fallback.some((color) => color.some((value) => value !== 0)),
  }
}

/** 仅换图时冻结有界小场；图片、无图和中断后的部分 fallback 使用同一个线性闭包。 */
export function mixBackgroundFields(left: CalibratedBackgroundField, right: CalibratedBackgroundField, amount: number): CalibratedBackgroundField {
  if (amount <= 0) return left
  if (amount >= 1) return right
  const scale = mixColor(left.scale, right.scale, amount)
  const first = left.scale.some((value) => value !== 0) ? left.artwork : undefined
  const second = right.scale.some((value) => value !== 0) ? right.artwork : undefined
  let artwork = first ?? second
  if (first && second && first !== second) {
    const samples = new Float64Array(ARTWORK_FIELD_SIZE * ARTWORK_FIELD_SIZE * 3)
    const a = new Float64Array(3), b = new Float64Array(3)
    for (let y = 0; y < ARTWORK_FIELD_SIZE; y += 1) for (let x = 0; x < ARTWORK_FIELD_SIZE; x += 1) {
      sampleArtworkLab(first, (x + 0.5) / ARTWORK_FIELD_SIZE, (y + 0.5) / ARTWORK_FIELD_SIZE, a)
      sampleArtworkLab(second, (x + 0.5) / ARTWORK_FIELD_SIZE, (y + 0.5) / ARTWORK_FIELD_SIZE, b)
      // 每轴先解码，再按校准贡献归一；不同来源码域和 gain 不会引入交叉项。
      for (let channel = 0; channel < 3; channel += 1) {
        const weight = scale[channel] ? amount * right.scale[channel] / scale[channel] : 0
        samples[(y * ARTWORK_FIELD_SIZE + x) * 3 + channel] = a[channel] * (1 - weight) + b[channel] * weight
      }
    }
    artwork = encodeArtworkField(samples, second.colorSpace)
  }
  const fallback = left.fallback.map((color, index) => mixColor(color, right.fallback[index], amount))
  return {
    artwork, scale, fallback,
    bias: mixColor(left.bias, right.bias, amount),
    anchor: mixColor(left.anchor, right.anchor, amount),
    hasFallback: fallback.some((color) => color.some((value) => value !== 0)),
  }
}

function mixColor(left: RgbUnit, right: RgbUnit, amount: number): RgbUnit {
  return left.map((value, channel) => value * (1 - amount) + right[channel] * amount) as RgbUnit
}