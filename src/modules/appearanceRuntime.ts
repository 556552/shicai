import { resolvedColorSchemeSnapshot } from '../colorScheme'
// 首帧脚本只恢复这份已经计算的色板，颜色算法留在设置懒分包中，不增加首屏请求。
export const APPEARANCE_STORAGE_KEY = 'random-token-studio:appearance:v1'
export const APPEARANCE_ROLES = [
  'canvas', 'canvas-raised', 'surface', 'surface-muted', 'surface-sidebar', 'surface-toolbar',
  'functional-glass', 'surface-popover', 'action-primary', 'action-hover', 'action-pressed',
  'action-on-soft', 'action-soft', 'focus-ring', 'brand', 'brand-soft', 'selected', 'selected-bg', 'text-selection',
]
const COLOR = /^#[\da-f]{6}$/i
const TOKEN = new RegExp(`^--user-appearance-(${APPEARANCE_ROLES.join('|')})-(light|dark)$`)

export type StoredAppearance = {
  version: 1
  colors: { action: string; selection: string; tint: string }
  tokens: Record<string, string>
}

export function readStoredAppearance(): StoredAppearance | null {
  try {
    const stored = JSON.parse(window.localStorage.getItem(APPEARANCE_STORAGE_KEY) || 'null') as StoredAppearance | null
    if (!stored || stored.version !== 1 || !stored.colors || !stored.tokens
      || !['action', 'selection', 'tint'].every((role) => COLOR.test(stored.colors[role as keyof StoredAppearance['colors']]))
      || Object.keys(stored.tokens).length !== 38
      || !Object.entries(stored.tokens).every(([key, color]) => TOKEN.test(key) && typeof color === 'string' && COLOR.test(color))) return null
    return stored
  } catch {
    return null
  }
}

/** 恢复当前主题的配色并同步浏览器区域；明暗判定复用公共入口，增强对比度仍由 CSS 管理。 */
export function applyStoredAppearance() {
  const root = document.documentElement
  const theme = resolvedColorSchemeSnapshot()
  const tokens = Object.fromEntries(Object.entries(readStoredAppearance()?.tokens ?? {})
    .filter(([key]) => key.endsWith(`-${theme}`))
    .map(([key, color]) => [key.slice(0, -theme.length - 1), color]))
  let changed = false
  // 只清理本功能拥有的变量；恢复默认不会覆盖主题、背景图片或其他产品配置。
  for (const key of Array.from(root.style)) {
    if (TOKEN.test(`${key}-light`) && !(key in tokens)) { root.style.removeProperty(key); changed = true }
  }
  for (const [key, color] of Object.entries(tokens)) {
    if (root.style.getPropertyValue(key) !== color) { root.style.setProperty(key, color); changed = true }
  }
  if (changed) root.dataset.appearanceRevision = String((Number(root.dataset.appearanceRevision) || 0) + 1)
  const canvas = tokens['--user-appearance-canvas'] || (theme === 'dark' ? '#141416' : '#f5f5f7')
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => { meta.content = canvas })
}