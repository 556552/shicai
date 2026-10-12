import { createAppearanceTokens, normalizeAppearanceColors, type AppearanceColors } from './appearancePalette'
import { APPEARANCE_STORAGE_KEY, applyStoredAppearance, readStoredAppearance } from './appearanceRuntime'

export function readAppearanceColors(): AppearanceColors | null {
  return normalizeAppearanceColors(readStoredAppearance()?.colors)
}

/** 明确应用后才落盘；保存失败保留原来的全页配色，草稿仍可继续编辑。 */
export function saveAppearanceColors(value: AppearanceColors | null): boolean {
  const colors = value === null ? null : normalizeAppearanceColors(value)
  if (value !== null && !colors) return false
  try {
    if (colors) window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify({ version: 1, colors, tokens: createAppearanceTokens(colors) }))
    else window.localStorage.removeItem(APPEARANCE_STORAGE_KEY)
  } catch {
    return false
  }
  applyStoredAppearance()
  return true
}