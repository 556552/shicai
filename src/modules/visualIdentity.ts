import type { CSSProperties } from 'react'
import type { MaterialAsset, MediaHistoryPayload } from '../resultTypes'
import type { MaterialGroup } from './appSupport'
import { materialAssetImageSrc } from './appSupport'

export type AmbientIntensity = 'quiet' | 'focus' | 'presentation'

export type AmbientSourceType = 'default' | 'group' | 'result' | 'history' | 'material'

export type AmbientPalette = {
  primary: string
  secondary: string
  accent: string
  primarySoft: string
  secondarySoft: string
  accentSoft: string
  surface: string
  ink: string
}

export type AmbientVisual = {
  key: string
  title: string
  subtitle?: string
  sourceType: AmbientSourceType
  artworkUrl?: string
  palette: AmbientPalette
  intensity: AmbientIntensity
}

export const DEFAULT_AMBIENT_VISUAL: AmbientVisual = {
  key: 'default',
  title: '随机素材工作台',
  subtitle: '等待选择素材库',
  sourceType: 'default',
  palette: paletteFromSeed('random-token-studio:default'),
  intensity: 'quiet',
}

export function buildGroupAmbientVisual(
  group: MaterialGroup | null,
  options: { itemCount?: number; enabledCount?: number } = {},
): AmbientVisual {
  if (!group || typeof group !== 'object') return DEFAULT_AMBIENT_VISUAL
  const safeOptions = options && typeof options === 'object' ? options : {}
  const groupId = safeText(group.id) || 'group'
  const groupName = safeText(group.name) || '未命名素材库'
  const updatedAt = safeText(group.updatedAt)
  const itemCount = Math.max(0, Math.floor(safeNumber(safeOptions.itemCount) ?? safeNumber(group.itemCount) ?? 0))
  const enabledCount = Math.max(0, Math.floor(safeNumber(safeOptions.enabledCount) ?? safeNumber(group.enabledCount) ?? 0))
  const countText = `${enabledCount} 可用 / ${itemCount} 条素材`
  const seed = `group:${groupId}:${groupName}:${updatedAt}:${countText}`
  return {
    key: `group:${groupId}:${updatedAt}`,
    title: groupName,
    subtitle: countText,
    sourceType: 'group',
    palette: paletteFromSeed(seed),
    intensity: 'quiet',
  }
}

export function buildResultAmbientVisual(input: {
  groupName?: string | null
  resultText: string
  resultCount: number
  payload: MediaHistoryPayload | null
  assets: MaterialAsset[]
  sourceLabel?: string | null
}): AmbientVisual {
  const source = (input && typeof input === 'object' ? input : {}) as Partial<typeof input>
  const groupName = safeText(source.groupName)
  const resultText = safeText(source.resultText)
  const resultCount = Math.max(0, Math.floor(safeNumber(source.resultCount) ?? 0))
  const payload = safeMediaPayload(source.payload)
  const assets = normalizeMaterialAssets(source.assets)
  const sourceLabel = safeText(source.sourceLabel)
  const artworkUrl = resultArtworkUrl(payload, assets)
  const title = firstResultTitle(payload, resultText) || groupName || '随机结果'
  const subtitle = sourceLabel || (groupName ? `${groupName} · ${resultCount} 条` : `${resultCount} 条结果`)
  const seed = [
    'result',
    groupName,
    resultCount,
    safeText(payload?.meta?.seed),
    safeText(payload?.meta?.poolHash),
    resultText.slice(0, 1200),
  ].join(':')

  return {
    key: `result:${hashString(seed)}:${artworkUrl ? 'artwork' : 'text'}`,
    title,
    subtitle,
    sourceType: 'result',
    artworkUrl,
    palette: paletteFromSeed(seed),
    intensity: 'focus',
  }
}

export function withAmbientPalette(visual: AmbientVisual, palette: AmbientPalette): AmbientVisual {
  const source = normalizeAmbientVisual(visual)
  return {
    ...source,
    palette: normalizeAmbientPalette(palette),
    key: `${source.key}:palette`,
  }
}

export function ambientVisualStyle(visual: AmbientVisual): CSSProperties {
  const palette = normalizeAmbientPalette(visual?.palette)
  return {
    '--ambient-primary': palette.primarySoft,
    '--ambient-secondary': palette.secondarySoft,
    '--ambient-accent': palette.accentSoft,
    '--ambient-primary-solid': palette.primary,
    '--ambient-secondary-solid': palette.secondary,
    '--ambient-accent-solid': palette.accent,
    '--ambient-surface': palette.surface,
    '--ambient-ink': palette.ink,
  } as CSSProperties
}

export async function resolveAmbientImagePalette(source: string): Promise<AmbientPalette | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null

  const image = await loadPaletteImage(source).catch(() => null)
  if (!image) return null

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null

  const size = 48
  const ratio = image.naturalWidth && image.naturalHeight
    ? Math.min(size / image.naturalWidth, size / image.naturalHeight, 1)
    : 1
  canvas.width = Math.max(1, Math.round((image.naturalWidth || size) * ratio))
  canvas.height = Math.max(1, Math.round((image.naturalHeight || size) * ratio))
  context.drawImage(image, 0, 0, canvas.width, canvas.height)

  let pixels: Uint8ClampedArray
  try {
    pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
  } catch {
    return null
  }

  const buckets = new Map<number, { r: number; g: number; b: number; weight: number; count: number }>()
  for (let index = 0; index < pixels.length; index += 4) {
    const alpha = pixels[index + 3] / 255
    if (alpha < 0.5) continue
    const r = pixels[index]
    const g = pixels[index + 1]
    const b = pixels[index + 2]
    const hsl = rgbToHsl(r, g, b)
    if (hsl.l < 0.08 || hsl.l > 0.97) continue
    // Album covers often carry their mood in pale warm skin/paper tones.
    if (hsl.s < 0.08 && (hsl.l < 0.72 || r < b + 6)) continue
    const bucket = Math.round(hsl.h / 18) * 18
    const lightWarmLift = hsl.l > 0.72 ? 0.16 : 0
    const chromaWeight = (Math.max(hsl.s, 0.12) + lightWarmLift) * (1 - Math.abs(hsl.l - 0.62) * 0.72) * alpha
    const current = buckets.get(bucket) ?? { r: 0, g: 0, b: 0, weight: 0, count: 0 }
    current.r += r * chromaWeight
    current.g += g * chromaWeight
    current.b += b * chromaWeight
    current.weight += chromaWeight
    current.count += 1
    buckets.set(bucket, current)
  }

  const ranked = [...buckets.values()]
    .filter((bucket) => bucket.weight > 0)
    .map((bucket) => ({
      r: Math.round(bucket.r / bucket.weight),
      g: Math.round(bucket.g / bucket.weight),
      b: Math.round(bucket.b / bucket.weight),
      weight: bucket.weight * Math.log(bucket.count + 1),
    }))
    .sort((left, right) => right.weight - left.weight)

  if (!ranked.length) return null
  const primary = ranked[0]
  const secondary = ranked.find((color) => hueDistance(rgbToHsl(primary.r, primary.g, primary.b).h, rgbToHsl(color.r, color.g, color.b).h) > 42)
    ?? shiftRgbHue(primary, 74)
  const accent = ranked.find((color) => hueDistance(rgbToHsl(primary.r, primary.g, primary.b).h, rgbToHsl(color.r, color.g, color.b).h) > 108)
    ?? shiftRgbHue(primary, 152)
  return paletteFromRgb(primary, secondary, accent)
}

function resultArtworkUrl(payload: MediaHistoryPayload | null, assets: MaterialAsset[]) {
  const safeAssets = normalizeMaterialAssets(assets)
  if (!safeAssets.length) return undefined
  const assetMap = new Map(safeAssets.map((asset) => [asset.id, asset]))
  const orderedAssets = (payload?.sequence ?? []).flatMap((itemId) => {
    const item = payload?.items?.[safeText(itemId)]
    const assetIds = Array.isArray(item?.assetIds) ? item.assetIds : []
    return assetIds.map((assetId) => assetMap.get(assetId)).filter((asset): asset is MaterialAsset => Boolean(asset))
  }) ?? []
  const candidate = [...orderedAssets, ...safeAssets].find((asset) => materialAssetImageSrc(asset, 'thumbnail'))
  return candidate ? materialAssetImageSrc(candidate, 'thumbnail') : undefined
}

function firstResultTitle(payload: MediaHistoryPayload | null, resultText: string) {
  const firstId = payload?.sequence[0]
  const firstItem = firstId === undefined ? null : payload?.items[safeText(firstId)] ?? null
  const title = safeText(firstItem?.title).trim() || safeText(firstItem?.text).trim()
  if (title) return title.slice(0, 80)
  return resultText.split(/\r\n|\r|\n/).map((line) => line.trim()).find(Boolean)?.slice(0, 80) ?? ''
}

function paletteFromSeed(seed: string): AmbientPalette {
  const hash = hashString(safeText(seed))
  const primaryHue = hash % 360
  const secondaryHue = (primaryHue + 62 + ((hash >>> 8) % 48)) % 360
  const accentHue = (primaryHue + 148 + ((hash >>> 16) % 56)) % 360
  const primarySaturation = 62 + (hash % 16)
  const secondarySaturation = 58 + ((hash >>> 4) % 18)
  const accentSaturation = 66 + ((hash >>> 12) % 18)
  return {
    primary: `hsl(${primaryHue} ${primarySaturation}% 52%)`,
    secondary: `hsl(${secondaryHue} ${secondarySaturation}% 48%)`,
    accent: `hsl(${accentHue} ${accentSaturation}% 58%)`,
    primarySoft: `hsl(${primaryHue} ${primarySaturation}% 52% / 0.34)`,
    secondarySoft: `hsl(${secondaryHue} ${secondarySaturation}% 48% / 0.26)`,
    accentSoft: `hsl(${accentHue} ${accentSaturation}% 58% / 0.22)`,
    surface: `hsl(${primaryHue} 28% 96% / 0.72)`,
    ink: `hsl(${primaryHue} 28% 15%)`,
  }
}

function paletteFromRgb(
  primary: { r: number; g: number; b: number },
  secondary: { r: number; g: number; b: number },
  accent: { r: number; g: number; b: number },
): AmbientPalette {
  const primaryHsl = rgbToHsl(primary.r, primary.g, primary.b)
  return {
    primary: rgb(primary),
    secondary: rgb(secondary),
    accent: rgb(accent),
    primarySoft: rgba(primary, 0.38),
    secondarySoft: rgba(secondary, 0.3),
    accentSoft: rgba(accent, 0.24),
    surface: `hsl(${Math.round(primaryHsl.h)} 26% 96% / 0.76)`,
    ink: `hsl(${Math.round(primaryHsl.h)} 30% 14%)`,
  }
}

function loadPaletteImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const safeSource = safeText(source)
    if (!safeSource) {
      reject(new Error('empty image source'))
      return
    }
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = safeSource
  })
}

function hashString(value: string) {
  const source = safeText(value)
  let hash = 2166136261
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function safeMediaPayload(value: unknown): MediaHistoryPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Partial<MediaHistoryPayload>
  return {
    version: Math.max(1, Math.floor(safeNumber(source.version) ?? 1)),
    sequence: Array.isArray(source.sequence)
      ? source.sequence.map(safeNumber).filter((item): item is number => item !== null)
      : [],
    items: source.items && typeof source.items === 'object' && !Array.isArray(source.items) ? source.items as MediaHistoryPayload['items'] : {},
    meta: source.meta && typeof source.meta === 'object' ? source.meta : undefined,
  }
}

function normalizeMaterialAssets(value: unknown): MaterialAsset[] {
  return Array.isArray(value)
    ? value.filter((asset): asset is MaterialAsset => Boolean(asset) && typeof asset === 'object' && !Array.isArray(asset))
    : []
}

function normalizeAmbientPalette(value: unknown): AmbientPalette {
  const source = value && typeof value === 'object' ? value as Partial<AmbientPalette> : {}
  const fallback = DEFAULT_AMBIENT_VISUAL.palette
  return {
    primary: safeText(source.primary) || fallback.primary,
    secondary: safeText(source.secondary) || fallback.secondary,
    accent: safeText(source.accent) || fallback.accent,
    primarySoft: safeText(source.primarySoft) || fallback.primarySoft,
    secondarySoft: safeText(source.secondarySoft) || fallback.secondarySoft,
    accentSoft: safeText(source.accentSoft) || fallback.accentSoft,
    surface: safeText(source.surface) || fallback.surface,
    ink: safeText(source.ink) || fallback.ink,
  }
}

function normalizeAmbientVisual(value: unknown): AmbientVisual {
  const source = value && typeof value === 'object' ? value as Partial<AmbientVisual> : {}
  const sourceType = source.sourceType === 'group' ||
    source.sourceType === 'result' ||
    source.sourceType === 'history' ||
    source.sourceType === 'material'
    ? source.sourceType
    : DEFAULT_AMBIENT_VISUAL.sourceType
  const intensity = source.intensity === 'focus' || source.intensity === 'presentation'
    ? source.intensity
    : DEFAULT_AMBIENT_VISUAL.intensity
  return {
    key: safeText(source.key) || DEFAULT_AMBIENT_VISUAL.key,
    title: safeText(source.title) || DEFAULT_AMBIENT_VISUAL.title,
    subtitle: safeText(source.subtitle) || undefined,
    sourceType,
    artworkUrl: safeText(source.artworkUrl) || undefined,
    palette: normalizeAmbientPalette(source.palette),
    intensity,
  }
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function rgb(color: { r: number; g: number; b: number }) {
  return `rgb(${color.r} ${color.g} ${color.b})`
}

function rgba(color: { r: number; g: number; b: number }, alpha: number) {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`
}

function rgbToHsl(r: number, g: number, b: number) {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const lightness = (max + min) / 2
  const delta = max - min
  if (!delta) return { h: 0, s: 0, l: lightness }
  const saturation = delta / (1 - Math.abs(2 * lightness - 1))
  const hue =
    max === red
      ? 60 * (((green - blue) / delta) % 6)
      : max === green
        ? 60 * ((blue - red) / delta + 2)
        : 60 * ((red - green) / delta + 4)
  return { h: (hue + 360) % 360, s: saturation, l: lightness }
}

function hueDistance(left: number, right: number) {
  const distance = Math.abs(left - right) % 360
  return Math.min(distance, 360 - distance)
}

function shiftRgbHue(color: { r: number; g: number; b: number }, shift: number) {
  const hsl = rgbToHsl(color.r, color.g, color.b)
  return hslToRgb((hsl.h + shift) % 360, Math.min(0.86, hsl.s + 0.08), Math.min(0.66, Math.max(0.42, hsl.l + 0.04)))
}

function hslToRgb(hue: number, saturation: number, lightness: number) {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1))
  const match = lightness - chroma / 2
  const [red, green, blue] =
    hue < 60 ? [chroma, x, 0]
      : hue < 120 ? [x, chroma, 0]
        : hue < 180 ? [0, chroma, x]
          : hue < 240 ? [0, x, chroma]
            : hue < 300 ? [x, 0, chroma]
              : [chroma, 0, x]
  return {
    r: Math.round((red + match) * 255),
    g: Math.round((green + match) * 255),
    b: Math.round((blue + match) * 255),
  }
}
