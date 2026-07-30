import type { SmartSeparatorMode } from '../documentImport'
import { MAX_GENERATION_COUNT } from './appSupport'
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
  generationCount: 1,
  allowRepeat: false,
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
    allowRepeat: Boolean(value.allowRepeat),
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
