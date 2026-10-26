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

const APPEARANCE_CHANGE_EVENT = 'random-token-studio:appearance-change'
let appliedAppearance: StoredAppearance | null = null

/** 设置面板订阅真正已应用的偏好；同页操作和跨页同步共用通知入口。 */
export function subscribeAppearancePreferences(onChange: () => void) {
  window.addEventListener(APPEARANCE_CHANGE_EVENT, onChange)
  return () => window.removeEventListener(APPEARANCE_CHANGE_EVENT, onChange)
}

function appearanceLuminance(hex: string) {
  return [1, 3, 5].reduce((sum, offset, index) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]
  }, 0)
}

/** 缓存是可损坏的数据：格式正确也不能让白字按钮或正文失去反差。每色只计算一次亮度。 */
export function validateStoredAppearance(value: unknown): StoredAppearance | null {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const stored = value as StoredAppearance
    if (stored.version !== 1 || !stored.colors || typeof stored.colors !== 'object' || Array.isArray(stored.colors)
      || !stored.tokens || typeof stored.tokens !== 'object' || Array.isArray(stored.tokens)
      || !['action', 'selection', 'tint'].every((role) => {
        const color = stored.colors[role as keyof StoredAppearance['colors']]
        return typeof color === 'string' && COLOR.test(color)
      }) || Object.keys(stored.tokens).length !== 38
      || !Object.entries(stored.tokens).every(([key, color]) => TOKEN.test(key) && typeof color === 'string' && COLOR.test(color))) return null
    const tokens = Object.fromEntries(Object.entries(stored.tokens).map(([key, color]) => [key, color.toLowerCase()]))
    const surfaces = APPEARANCE_ROLES.slice(0, 8)
    const backgrounds = [...surfaces, 'action-soft', 'brand-soft', 'selected-bg', 'text-selection']
    for (const theme of ['light', 'dark']) {
      const luma = Object.fromEntries(APPEARANCE_ROLES.map((role) => [role, appearanceLuminance(tokens[`--user-appearance-${role}-${theme}`])]))
      const ratio = (first: number, second: number) => (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
      if (['action-primary', 'action-hover', 'action-pressed'].some((role) => ratio(1, luma[role]) < 4.5)
        || ['action-on-soft', 'selected', 'brand', 'focus-ring'].some((role) => backgrounds.some((background) => ratio(luma[role], luma[background]) < 7))
        || !(luma['canvas-raised'] > luma.canvas && luma.surface > luma['canvas-raised'])
        || (theme === 'dark' ? luma['surface-muted'] <= luma.surface || ratio(luma['action-primary'], luma.canvas) < 3 : luma['surface-muted'] >= luma.canvas)) return null
      const text = (theme === 'dark' ? ['#f5f5f7', '#d1d1d6', '#adaeb5'] : ['#1d1d1f', '#515154', '#66666c']).map(appearanceLuminance)
      if (text.some((color) => surfaces.some((role) => ratio(color, luma[role]) < 4.5))
        || backgrounds.some((role) => ratio(text[0], luma[role]) < 4.5)) return null
    }
    return { version: 1, colors: { action: stored.colors.action.toLowerCase(), selection: stored.colors.selection.toLowerCase(), tint: stored.colors.tint.toLowerCase() }, tokens }
  } catch {
    return null
  }
}

/** 拒绝过大原文后再解析；不可读取与明确无效必须区分，前者可由调用方保留最近已应用的配色。 */
export function readAppearanceStorage(): { value: StoredAppearance | null; unavailable: boolean } {
  let raw: string | null
  try { raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY) } catch { return { value: null, unavailable: true } }
  if (raw === null || typeof raw !== 'string' || raw.length > 8192) return { value: null, unavailable: false }
  try { return { value: validateStoredAppearance(JSON.parse(raw)), unavailable: false } } catch { return { value: null, unavailable: false } }
}

function consumeBootAppearance() {
  if (typeof window === 'undefined') return
  const browser = window as Window & { __rtsAppearanceAtBoot?: unknown }
  if (!('__rtsAppearanceAtBoot' in browser)) return
  const boot = validateStoredAppearance(browser.__rtsAppearanceAtBoot)
  delete browser.__rtsAppearanceAtBoot
  if (appliedAppearance === null) appliedAppearance = boot
}

export function readStoredAppearance(): StoredAppearance | null {
  consumeBootAppearance()
  const stored = readAppearanceStorage()
  // 临时读取拒绝不代表用户删除了偏好；明确缺失或损坏的缓存仍回退默认。
  return stored.unavailable ? appliedAppearance : stored.value
}

/** 恢复当前主题的配色并同步浏览器区域；明暗判定复用公共入口，增强对比度仍由 CSS 管理。 */
export function applyStoredAppearance(value?: StoredAppearance | null) {
  consumeBootAppearance()
  const root = document.documentElement
  const theme = resolvedColorSchemeSnapshot()
  const next = value === undefined ? readStoredAppearance() : value
  const preferenceChanged = JSON.stringify(next?.colors ?? null) !== JSON.stringify(appliedAppearance?.colors ?? null)
  const tokens = Object.fromEntries(Object.entries(next?.tokens ?? {})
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
  const canvas = tokens['--user-appearance-canvas'] || (theme === 'dark' ? '#1f1f1f' : '#ffffff')
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => { meta.content = canvas })
  appliedAppearance = next
  if ((changed || preferenceChanged) && typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event(APPEARANCE_CHANGE_EVENT))
}