import { createAppearanceTokens, normalizeAppearanceColors, type AppearanceColors } from './appearancePalette'
import { APPEARANCE_STORAGE_KEY, applyStoredAppearance, readStoredAppearance } from './appearanceRuntime'

export function readAppearanceColors(): AppearanceColors | null {
  return normalizeAppearanceColors(readStoredAppearance()?.colors)
}

/** 明确应用后才落盘；保存失败保留原来的全页配色，草稿仍可继续编辑。 */
export function saveAppearanceColors(value: AppearanceColors | null): boolean {
  try {
    const colors = value === null ? null : normalizeAppearanceColors(value)
    if (value !== null && !colors) return false
    const record = colors ? { version: 1 as const, colors, tokens: createAppearanceTokens(colors) } : null
    if (record) window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(record))
    else window.localStorage.removeItem(APPEARANCE_STORAGE_KEY)
    // 成功写入后直接应用这份已校验的记录，不再重复读取，避免临时读取失败误清空配色。
    applyStoredAppearance(record)
    return true
  } catch {
    return false
  }
}