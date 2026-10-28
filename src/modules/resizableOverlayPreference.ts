import { clampResizableOverlaySize, type ResizableOverlaySize } from './resizableOverlayGeometry'

export const MATERIAL_DETAIL_OVERLAY_STORAGE_KEY = 'random-token-studio-material-detail-overlay-v1'
export const MATERIAL_DETAIL_OVERLAY_MIN_WIDTH = 720
export const MATERIAL_DETAIL_OVERLAY_MIN_HEIGHT = 420
export const MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH = 1120
export const MATERIAL_DETAIL_OVERLAY_DEFAULT_WIDTH_WITH_OUTLINE = 1120
export const MATERIAL_DETAIL_OVERLAY_DEFAULT_HEIGHT = 860
// 阅读工作区需要同时容纳正文与检查器；已调整过的弹层尺寸仍由用户偏好决定。
export const MATERIAL_DETAIL_READING_DEFAULT_WIDTH = 1280
export const MATERIAL_DETAIL_READING_DEFAULT_HEIGHT = 900
// 与 .material-detail-overlay 的 --apple-space-4 内边距对齐，夹紧时按视口减去两侧留白。
export const MATERIAL_DETAIL_OVERLAY_INSET = 16

export type ResizableOverlayPreference = ResizableOverlaySize & {
  customized: boolean
  maximized: boolean
}

type StorageReader = Pick<Storage, 'getItem' | 'setItem'>

function finitePositive(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

function browserStorage(): StorageReader | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function defaultResizableOverlayPreference(
  defaultWidth: number,
  defaultHeight: number,
): ResizableOverlayPreference {
  return {
    width: defaultWidth,
    height: defaultHeight,
    customized: false,
    maximized: false,
  }
}

export function normalizeResizableOverlayPreference(
  value: unknown,
  defaults: { defaultWidth: number; defaultHeight: number; minWidth: number; minHeight: number; maxWidth: number; maxHeight: number },
): ResizableOverlayPreference {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  const fallback = defaultResizableOverlayPreference(defaults.defaultWidth, defaults.defaultHeight)
  const width = finitePositive(source.width)
  const height = finitePositive(source.height)
  const size = clampResizableOverlaySize(
    {
      width: width ?? fallback.width,
      height: height ?? fallback.height,
    },
    {
      minWidth: defaults.minWidth,
      minHeight: defaults.minHeight,
      maxWidth: defaults.maxWidth,
      maxHeight: defaults.maxHeight,
    },
  )
  return {
    width: size.width,
    height: size.height,
    customized: source.customized === true,
    maximized: source.maximized === true,
  }
}

export function readResizableOverlayPreference(
  storageKey: string,
  defaults: { defaultWidth: number; defaultHeight: number; minWidth: number; minHeight: number; maxWidth: number; maxHeight: number },
  storage = browserStorage(),
) {
  if (!storage) return normalizeResizableOverlayPreference(null, defaults)
  try {
    return normalizeResizableOverlayPreference(JSON.parse(storage.getItem(storageKey) ?? 'null'), defaults)
  } catch {
    return normalizeResizableOverlayPreference(null, defaults)
  }
}

export function writeResizableOverlayPreference(
  storageKey: string,
  preference: ResizableOverlayPreference,
  defaults: { defaultWidth: number; defaultHeight: number; minWidth: number; minHeight: number; maxWidth: number; maxHeight: number },
  storage = browserStorage(),
) {
  const normalized = normalizeResizableOverlayPreference(preference, defaults)
  if (!storage) return normalized
  try {
    storage.setItem(storageKey, JSON.stringify(normalized))
  } catch {
    // 本机存储不可用时只保留当前会话尺寸，不阻断弹层操作。
  }
  return normalized
}
