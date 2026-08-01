import {
  DEFAULT_DOCUMENT_SPLIT_OPTIONS,
  type DocumentSplitOptions,
} from './documentImport'

export type ImageOutputFormat = 'image/webp' | 'image/jpeg' | 'image/png'

export type DocumentImportPreset = {
  id: string
  name: string
  splitOptions: DocumentSplitOptions
  renderScale: number
  imageOutputFormat: ImageOutputFormat
  imageQuality: number
  autoSliceHeight: number
  skipBlankSlices: boolean
  trimBlankMargins: boolean
  titleTemplate: string
  version: number
}

export type DocumentImportPresetConfig = Omit<DocumentImportPreset, 'id' | 'name'>

export const DOCUMENT_IMPORT_PRESETS_KEY = 'random-token-studio-document-import-presets'

export const DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG: DocumentImportPresetConfig = {
  splitOptions: DEFAULT_DOCUMENT_SPLIT_OPTIONS,
  renderScale: 1.55,
  imageOutputFormat: 'image/webp',
  imageQuality: 0.9,
  autoSliceHeight: 720,
  skipBlankSlices: true,
  trimBlankMargins: true,
  titleTemplate: '{文件名}-第{页码}页-{类型}{序号}',
  version: 1,
}

export function readDocumentImportPresets(): DocumentImportPreset[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DOCUMENT_IMPORT_PRESETS_KEY) ?? '[]') as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.map(normalizeDocumentImportPreset).filter((preset): preset is DocumentImportPreset => Boolean(preset))
  } catch {
    return []
  }
}

export function writeDocumentImportPresets(presets: DocumentImportPreset[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(DOCUMENT_IMPORT_PRESETS_KEY, JSON.stringify(presets))
  } catch {
    // 导入预设属于辅助信息，存储失败不应阻断主流程。
  }
}

export function upsertDocumentImportPreset(name: string, config: Record<string, unknown>) {
  const preset = normalizeDocumentImportPreset({
    ...config,
    id: `template-${stableHash(name)}`,
    name,
  })
  if (!preset) return null
  const current = readDocumentImportPresets()
  const next = [preset, ...current.filter((entry) => entry.id !== preset.id && entry.name !== preset.name)].slice(0, 20)
  writeDocumentImportPresets(next)
  return preset
}

export function normalizeDocumentImportPreset(value: unknown): DocumentImportPreset | null {
  if (!value || typeof value !== 'object') return null
  const imageOutputFormat = safeGet(value, 'imageOutputFormat')
  return {
    id: safeText(safeGet(value, 'id')) || randomId(),
    name: (safeText(safeGet(value, 'name')) || '文档拆分预设').slice(0, 40),
    splitOptions: normalizeSplitOptions(safeGet(value, 'splitOptions')),
    renderScale: clampNumber(safeNumber(safeGet(value, 'renderScale')) ?? DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.renderScale, 0.8, 3),
    imageOutputFormat: isImageOutputFormat(imageOutputFormat) ? imageOutputFormat : 'image/webp',
    imageQuality: clampNumber(safeNumber(safeGet(value, 'imageQuality')) ?? DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.imageQuality, 0.5, 1),
    autoSliceHeight: Math.max(24, Math.round(safeNumber(safeGet(value, 'autoSliceHeight')) ?? DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.autoSliceHeight)),
    skipBlankSlices: safeGet(value, 'skipBlankSlices') !== false,
    trimBlankMargins: safeGet(value, 'trimBlankMargins') !== false,
    titleTemplate: safeText(safeGet(value, 'titleTemplate')) || DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.titleTemplate,
    version: safeNumber(safeGet(value, 'version')) ?? 1,
  }
}

function normalizeSplitOptions(value: unknown): DocumentSplitOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_DOCUMENT_SPLIT_OPTIONS }
  const mode = safeGet(value, 'mode')
  const smartMode = safeGet(value, 'smartMode')
  const sourceType = safeGet(value, 'sourceType')
  const minChars = Math.max(0, Math.floor(safeNumber(safeGet(value, 'minChars')) ?? DEFAULT_DOCUMENT_SPLIT_OPTIONS.minChars))
  const maxChars = Math.max(minChars, Math.floor(safeNumber(safeGet(value, 'maxChars')) ?? DEFAULT_DOCUMENT_SPLIT_OPTIONS.maxChars))
  return {
    ...DEFAULT_DOCUMENT_SPLIT_OPTIONS,
    mode: isSplitMode(mode) ? mode : DEFAULT_DOCUMENT_SPLIT_OPTIONS.mode,
    separator: safeText(safeGet(value, 'separator')) || DEFAULT_DOCUMENT_SPLIT_OPTIONS.separator,
    minChars,
    maxChars,
    smartMode: isSmartMode(smartMode) ? smartMode : DEFAULT_DOCUMENT_SPLIT_OPTIONS.smartMode,
    sourceType: isSourceType(sourceType) ? sourceType : DEFAULT_DOCUMENT_SPLIT_OPTIONS.sourceType,
  }
}

function isImageOutputFormat(value: unknown): value is ImageOutputFormat {
  return value === 'image/webp' || value === 'image/jpeg' || value === 'image/png'
}

function isSplitMode(value: unknown): value is DocumentSplitOptions['mode'] {
  return value === 'auto' || value === 'heading' || value === 'blank' || value === 'separator' || value === 'page' || value === 'fixed' || value === 'smart'
}

function isSmartMode(value: unknown): value is NonNullable<DocumentSplitOptions['smartMode']> {
  return value === 'conservative' || value === 'balanced' || value === 'aggressive'
}

function isSourceType(value: unknown): value is NonNullable<DocumentSplitOptions['sourceType']> {
  return value === 'text' || value === 'markdown' || value === 'pdf-text' || value === 'pdf-ocr' || value === 'image-ocr'
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function safeGet(value: unknown, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  try {
    return (value as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
    ? String(value)
    : ''
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function stableHash(value: string) {
  let hash = 0x811c9dc5
  for (const char of value) {
    hash ^= char.charCodeAt(0)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}
