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

// 中文注释：是什么：buildGroupAmbientVisual 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildGroupAmbientVisual 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function buildGroupAmbientVisual(
  group: MaterialGroup | null,
  options: { itemCount?: number; enabledCount?: number } = {},
): AmbientVisual {
  if (!group || typeof group !== 'object') return DEFAULT_AMBIENT_VISUAL
  const safeOptions = options && typeof options === 'object' ? options : {}
  const groupId = safeText(safeGet(group, 'id')) || 'group'
  const groupName = safeText(safeGet(group, 'name')) || '未命名素材库'
  const updatedAt = safeText(safeGet(group, 'updatedAt'))
  const itemCount = Math.max(0, Math.floor(safeNumber(safeGet(safeOptions, 'itemCount')) ?? safeNumber(safeGet(group, 'itemCount')) ?? 0))
  const enabledCount = Math.max(0, Math.floor(safeNumber(safeGet(safeOptions, 'enabledCount')) ?? safeNumber(safeGet(group, 'enabledCount')) ?? 0))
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

// 中文注释：是什么：buildResultAmbientVisual 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildResultAmbientVisual 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function buildResultAmbientVisual(input: {
  groupName?: string | null
  resultText: string
  resultCount: number
  payload: MediaHistoryPayload | null
  assets: MaterialAsset[]
  sourceLabel?: string | null
}): AmbientVisual {
  const source = (input && typeof input === 'object' ? input : {}) as Partial<typeof input>
  const groupName = safeText(safeGet(source, 'groupName'))
  const resultText = safeText(safeGet(source, 'resultText'))
  const resultCount = Math.max(0, Math.floor(safeNumber(safeGet(source, 'resultCount')) ?? 0))
  const payload = safeMediaPayload(safeGet(source, 'payload'))
  const assets = normalizeMaterialAssets(safeGet(source, 'assets'))
  const sourceLabel = safeText(safeGet(source, 'sourceLabel'))
  const artworkUrl = resultArtworkUrl(payload, assets)
  const title = firstResultTitle(payload, resultText) || groupName || '随机结果'
  const subtitle = sourceLabel || (groupName ? `${groupName} · ${resultCount} 条` : `${resultCount} 条结果`)
  const seed = [
    'result',
    groupName,
    resultCount,
    safeText(safeGet(safeGet(payload, 'meta'), 'seed')),
    safeText(safeGet(safeGet(payload, 'meta'), 'poolHash')),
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

// 中文注释：是什么：withAmbientPalette 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 withAmbientPalette 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function withAmbientPalette(visual: AmbientVisual, palette: AmbientPalette): AmbientVisual {
  const source = normalizeAmbientVisual(visual)
  return {
    ...source,
    palette: normalizeAmbientPalette(palette),
    key: `${source.key}:palette`,
  }
}

// 中文注释：是什么：ambientVisualStyle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 ambientVisualStyle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function ambientVisualStyle(visual: AmbientVisual): CSSProperties {
  const palette = normalizeAmbientPalette(safeGet(visual, 'palette'))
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

// 中文注释：是什么：resolveAmbientImagePalette 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveAmbientImagePalette 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export async function resolveAmbientImagePalette(source: string): Promise<AmbientPalette | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null

  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((bucket) => bucket.weight > 0)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((bucket) => ({
      r: Math.round(bucket.r / bucket.weight),
      g: Math.round(bucket.g / bucket.weight),
      b: Math.round(bucket.b / bucket.weight),
      weight: bucket.weight * Math.log(bucket.count + 1),
    }))
    // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .sort((left, right) => right.weight - left.weight)

  if (!ranked.length) return null
  const primary = ranked[0]
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const secondary = ranked.find((color) => hueDistance(rgbToHsl(primary.r, primary.g, primary.b).h, rgbToHsl(color.r, color.g, color.b).h) > 42)
    ?? shiftRgbHue(primary, 74)
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const accent = ranked.find((color) => hueDistance(rgbToHsl(primary.r, primary.g, primary.b).h, rgbToHsl(color.r, color.g, color.b).h) > 108)
    ?? shiftRgbHue(primary, 152)
  return paletteFromRgb(primary, secondary, accent)
}

// 中文注释：是什么：resultArtworkUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resultArtworkUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function resultArtworkUrl(payload: MediaHistoryPayload | null, assets: MaterialAsset[]) {
  const safeAssets = normalizeMaterialAssets(assets)
  if (!safeAssets.length) return undefined
  const assetEntries = safeAssets
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((asset): [string, MaterialAsset] => [materialAssetKey(asset), asset])
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter(([key]) => Boolean(key))
  const assetMap = new Map(assetEntries)
  // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const orderedAssets = (payload?.sequence ?? []).flatMap((itemId) => {
    const item = safeGet(safeGet(payload, 'items'), safeText(itemId))
    const assetIds = Array.isArray(safeGet(item, 'assetIds')) ? safeGet(item, 'assetIds') as unknown[] : []
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return assetIds.map((assetId) => assetMap.get(safeText(assetId))).filter((asset): asset is MaterialAsset => Boolean(asset))
  }) ?? []
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const candidate = [...orderedAssets, ...safeAssets].find((asset) => materialAssetImageSrc(asset, 'thumbnail'))
  return candidate ? materialAssetImageSrc(candidate, 'thumbnail') : undefined
}

// 中文注释：是什么：firstResultTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 firstResultTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function firstResultTitle(payload: MediaHistoryPayload | null, resultText: string) {
  const firstId = payload?.sequence[0]
  const firstItem = firstId === undefined ? null : safeGet(safeGet(payload, 'items'), safeText(firstId))
  const title = safeText(safeGet(firstItem, 'title')).trim() || safeText(safeGet(firstItem, 'text')).trim()
  if (title) return title.slice(0, 80)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return resultText.split(/\r\n|\r|\n/).map((line) => line.trim()).find(Boolean)?.slice(0, 80) ?? ''
}

// 中文注释：是什么：paletteFromSeed 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 paletteFromSeed 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：paletteFromRgb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 paletteFromRgb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：loadPaletteImage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadPaletteImage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function loadPaletteImage(source: string) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const safeSource = safeText(source)
    if (!safeSource) {
      reject(new Error('empty image source'))
      return
    }
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = safeSource
  })
}

// 中文注释：是什么：hashString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hashString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hashString(value: string) {
  const source = safeText(value)
  let hash = 2166136261
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

// 中文注释：是什么：safeMediaPayload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeMediaPayload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeMediaPayload(value: unknown): MediaHistoryPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Partial<MediaHistoryPayload>
  return {
    version: Math.max(1, Math.floor(safeNumber(safeGet(source, 'version')) ?? 1)),
    sequence: Array.isArray(safeGet(source, 'sequence'))
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      ? (safeGet(source, 'sequence') as unknown[]).map(safeNumber).filter((item): item is number => item !== null)
      : [],
    items: safeGet(source, 'items') && typeof safeGet(source, 'items') === 'object' && !Array.isArray(safeGet(source, 'items')) ? safeGet(source, 'items') as MediaHistoryPayload['items'] : {},
    meta: safeGet(source, 'meta') && typeof safeGet(source, 'meta') === 'object' ? safeGet(source, 'meta') as MediaHistoryPayload['meta'] : undefined,
  }
}

// 中文注释：是什么：normalizeMaterialAssets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMaterialAssets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeMaterialAssets(value: unknown): MaterialAsset[] {
  return Array.isArray(value)
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? value.filter((asset): asset is MaterialAsset => Boolean(asset) && typeof asset === 'object' && !Array.isArray(asset))
    : []
}

// 中文注释：是什么：materialAssetKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 materialAssetKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
const materialAssetKey = (asset: MaterialAsset) => {
  return safeText(safeGet(asset, 'id')) ||
    safeText(safeGet(asset, 'url')) ||
    safeText(safeGet(asset, 'dataUrl')) ||
    safeText(safeGet(asset, 'thumbnailUrl'))
}

// 中文注释：是什么：normalizeAmbientPalette 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeAmbientPalette 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeAmbientPalette(value: unknown): AmbientPalette {
  const source = value && typeof value === 'object' ? value as Partial<AmbientPalette> : {}
  const fallback = DEFAULT_AMBIENT_VISUAL.palette
  return {
    primary: safeText(safeGet(source, 'primary')) || fallback.primary,
    secondary: safeText(safeGet(source, 'secondary')) || fallback.secondary,
    accent: safeText(safeGet(source, 'accent')) || fallback.accent,
    primarySoft: safeText(safeGet(source, 'primarySoft')) || fallback.primarySoft,
    secondarySoft: safeText(safeGet(source, 'secondarySoft')) || fallback.secondarySoft,
    accentSoft: safeText(safeGet(source, 'accentSoft')) || fallback.accentSoft,
    surface: safeText(safeGet(source, 'surface')) || fallback.surface,
    ink: safeText(safeGet(source, 'ink')) || fallback.ink,
  }
}

// 中文注释：是什么：normalizeAmbientVisual 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeAmbientVisual 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeAmbientVisual(value: unknown): AmbientVisual {
  const source = value && typeof value === 'object' ? value as Partial<AmbientVisual> : {}
  const sourceTypeValue = safeGet(source, 'sourceType')
  const sourceType = sourceTypeValue === 'group' ||
    sourceTypeValue === 'result' ||
    sourceTypeValue === 'history' ||
    sourceTypeValue === 'material'
    ? sourceTypeValue
    : DEFAULT_AMBIENT_VISUAL.sourceType
  const intensityValue = safeGet(source, 'intensity')
  const intensity = intensityValue === 'focus' || intensityValue === 'presentation' || intensityValue === 'quiet'
    ? intensityValue
    : DEFAULT_AMBIENT_VISUAL.intensity
  return {
    key: safeText(safeGet(source, 'key')) || DEFAULT_AMBIENT_VISUAL.key,
    title: safeText(safeGet(source, 'title')) || DEFAULT_AMBIENT_VISUAL.title,
    subtitle: safeText(safeGet(source, 'subtitle')) || undefined,
    sourceType,
    artworkUrl: safeText(safeGet(source, 'artworkUrl')) || undefined,
    palette: normalizeAmbientPalette(safeGet(source, 'palette')),
    intensity,
  }
}

// 中文注释：是什么：safeGet 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeGet 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
const safeGet = (value: unknown, key: PropertyKey) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  try {
    return (value as Record<PropertyKey, unknown>)[key]
  } catch {
    return undefined
  }
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

// 中文注释：是什么：rgb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rgb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function rgb(color: { r: number; g: number; b: number }) {
  return `rgb(${color.r} ${color.g} ${color.b})`
}

// 中文注释：是什么：rgba 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rgba 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function rgba(color: { r: number; g: number; b: number }, alpha: number) {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`
}

// 中文注释：是什么：rgbToHsl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rgbToHsl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：hueDistance 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hueDistance 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hueDistance(left: number, right: number) {
  const distance = Math.abs(left - right) % 360
  return Math.min(distance, 360 - distance)
}

// 中文注释：是什么：shiftRgbHue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shiftRgbHue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function shiftRgbHue(color: { r: number; g: number; b: number }, shift: number) {
  const hsl = rgbToHsl(color.r, color.g, color.b)
  return hslToRgb((hsl.h + shift) % 360, Math.min(0.86, hsl.s + 0.08), Math.min(0.66, Math.max(0.42, hsl.l + 0.04)))
}

// 中文注释：是什么：hslToRgb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hslToRgb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
