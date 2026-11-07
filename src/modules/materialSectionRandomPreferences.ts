import type { SmartSeparatorMode } from '../documentImport'
import { DEFAULT_GENERATION_COUNT, MAX_GENERATION_COUNT, type MaterialItem } from './appSupport'
import type { MaterialSectionExportFormat, MaterialSectionSplitMode } from './materialSectionRandom'

export const MATERIAL_SECTION_RANDOM_PREFERENCES_KEY = 'random-token-studio-material-section-random-preferences'

export type MaterialSectionRandomPreferences = {
  version: 1
  splitMode: MaterialSectionSplitMode
  smartMode: SmartSeparatorMode
  generationCount: number
  allowRepeat: boolean
  separator: string
  customHeadingRuleText: string
  exportFormat: MaterialSectionExportFormat
}

export const DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES: MaterialSectionRandomPreferences = {
  version: 1,
  splitMode: 'major',
  smartMode: 'conservative',
  generationCount: DEFAULT_GENERATION_COUNT,
  allowRepeat: true,
  separator: '---',
  customHeadingRuleText: '',
  exportFormat: 'txt',
}

export function normalizeMaterialSectionRandomPreferences(
  source: unknown,
): MaterialSectionRandomPreferences {
  const value = source && typeof source === 'object' && !Array.isArray(source)
    ? source as Partial<MaterialSectionRandomPreferences>
    : {}
  const count = Math.floor(Number(value.generationCount))
  return {
    version: 1,
    splitMode: value.splitMode === 'all' || value.splitMode === 'separator' ? value.splitMode : 'major',
    smartMode: value.smartMode === 'balanced' || value.smartMode === 'aggressive'
      ? value.smartMode
      : 'conservative',
    generationCount: Number.isFinite(count)
      ? Math.min(MAX_GENERATION_COUNT, Math.max(1, count))
      : DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES.generationCount,
    // 未保存的偏好使用统一默认；显式关闭重复的设置仍然保留。
    allowRepeat: typeof value.allowRepeat === 'boolean' ? value.allowRepeat : DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES.allowRepeat,
    separator: typeof value.separator === 'string' && value.separator.trim()
      ? value.separator.slice(0, 80)
      : DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES.separator,
    customHeadingRuleText: typeof value.customHeadingRuleText === 'string'
      ? value.customHeadingRuleText.slice(0, 10_000)
      : '',
    exportFormat: value.exportFormat === 'json' || value.exportFormat === 'csv' ? value.exportFormat : 'txt',
  }
}

export function readMaterialSectionRandomPreferences(): MaterialSectionRandomPreferences {
  if (typeof window === 'undefined') return DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES
  try {
    return normalizeMaterialSectionRandomPreferences(
      JSON.parse(window.localStorage.getItem(MATERIAL_SECTION_RANDOM_PREFERENCES_KEY) ?? '{}'),
    )
  } catch {
    return DEFAULT_MATERIAL_SECTION_RANDOM_PREFERENCES
  }
}

export function writeMaterialSectionRandomPreferences(preferences: MaterialSectionRandomPreferences) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      MATERIAL_SECTION_RANDOM_PREFERENCES_KEY,
      JSON.stringify(normalizeMaterialSectionRandomPreferences(preferences)),
    )
  } catch {
    // 浏览器禁止本地存储时仅影响下次打开，不中断当前随机流程。
  }
}


const MATERIAL_SECTION_RANDOM_RESTORE_KEY = `${MATERIAL_SECTION_RANDOM_PREFERENCES_KEY}-restore`

export type MaterialSectionRandomRestore = {
  materialId: number
  seed: string
  includedSectionIds?: string[]
  contentSignature?: string
  splitSignature?: string
}

/** 优先复用服务端内容哈希；旧素材没有哈希时，用正文指纹检测内容变化。 */
export function materialSectionContentSignature(item: Pick<MaterialItem, 'contentHash' | 'value'>) {
  return item.contentHash ? `content:${item.contentHash}` : `text:${item.value.length}:${sectionSignatureHash(item.value)}`
}

export function materialSectionSplitSignature(preferences: MaterialSectionRandomPreferences) {
  return sectionSignatureHash(JSON.stringify([preferences.splitMode, preferences.smartMode, preferences.separator, preferences.customHeadingRuleText]))
}

function sectionSignatureHash(text: string) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619)
  return (value >>> 0).toString(36)
}

export function readMaterialSectionRandomRestore(materialId: number): MaterialSectionRandomRestore | null {
  if (typeof window === 'undefined') return null
  try {
    const value = JSON.parse(window.localStorage.getItem(MATERIAL_SECTION_RANDOM_RESTORE_KEY) ?? 'null') as MaterialSectionRandomRestore | null
    if (!value || value.materialId !== materialId) return null
    const ids = value.includedSectionIds
    return {
      materialId, seed: typeof value.seed === 'string' ? value.seed.slice(0, 200) : '',
      ...(Array.isArray(ids) && ids.length <= 50_000 && ids.every((id) => typeof id === 'string' && id.length <= 100)
        ? { includedSectionIds: [...new Set(ids)] } : {}),
      ...(typeof value.contentSignature === 'string' ? { contentSignature: value.contentSignature.slice(0, 200) } : {}),
      ...(typeof value.splitSignature === 'string' ? { splitSignature: value.splitSignature.slice(0, 200) } : {}),
    }
  } catch { return null }
}

/** 只保存最近一次历史复用的上下文，按素材和正文指纹隔离，不把候选列表扩大成全局设置。 */
export function writeMaterialSectionRandomRestore(value: MaterialSectionRandomRestore) {
  if (typeof window === 'undefined') return
  try { window.localStorage.setItem(MATERIAL_SECTION_RANDOM_RESTORE_KEY, JSON.stringify(value)) }
  catch { /* 禁止存储或容量不足时，规则恢复仍可继续，段落选择保持默认。 */ }
}