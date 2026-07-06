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
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DOCUMENT_IMPORT_PRESETS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.map(normalizeDocumentImportPreset).filter((preset): preset is DocumentImportPreset => Boolean(preset))
  } catch {
    return []
  }
}

export function writeDocumentImportPresets(presets: DocumentImportPreset[]) {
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
  const source = value as Partial<DocumentImportPreset>
  const splitOptions = source.splitOptions && typeof source.splitOptions === 'object'
    ? { ...DEFAULT_DOCUMENT_SPLIT_OPTIONS, ...source.splitOptions }
    : DEFAULT_DOCUMENT_SPLIT_OPTIONS
  return {
    id: `${source.id ?? randomId()}`,
    name: `${source.name ?? '文档拆分预设'}`.slice(0, 40),
    splitOptions,
    renderScale: clampNumber(Number(source.renderScale ?? DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.renderScale), 0.8, 3),
    imageOutputFormat: isImageOutputFormat(source.imageOutputFormat) ? source.imageOutputFormat : 'image/webp',
    imageQuality: clampNumber(Number(source.imageQuality ?? DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.imageQuality), 0.5, 1),
    autoSliceHeight: Math.max(24, Math.round(Number(source.autoSliceHeight ?? DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.autoSliceHeight))),
    skipBlankSlices: source.skipBlankSlices !== false,
    trimBlankMargins: source.trimBlankMargins !== false,
    titleTemplate: `${source.titleTemplate ?? DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.titleTemplate}`,
    version: Number(source.version ?? 1),
  }
}

function isImageOutputFormat(value: unknown): value is ImageOutputFormat {
  return value === 'image/webp' || value === 'image/jpeg' || value === 'image/png'
}

function clampNumber(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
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
