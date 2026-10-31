export type AppearanceColors = { action: string; selection: string; tint: string }
export const DEFAULT_APPEARANCE_COLORS: AppearanceColors = { action: '#d60017', selection: '#d60017', tint: '#87878c' }

export const APPEARANCE_PRESETS: Array<{ id: string; label: string; colors: AppearanceColors | null }> = [
  { id: 'default', label: '默认配色', colors: null },
  { id: 'ocean', label: '海蓝', colors: { action: '#2563a6', selection: '#246a87', tint: '#6c8ca5' } },
  { id: 'forest', label: '森林', colors: { action: '#28704c', selection: '#526d39', tint: '#789082' } },
  { id: 'plum', label: '紫藤', colors: { action: '#75519a', selection: '#905a82', tint: '#95869e' } },
  { id: 'graphite', label: '石墨', colors: { action: '#555d68', selection: '#62606e', tint: '#878992' } },
  { id: 'music', label: '音乐红', colors: { action: '#d60017', selection: '#d60017', tint: '#87878c' } },
]

/** 只接受颜色，不接受 CSS 表达式；配置与首帧缓存均不会注入任意样式。 */
export function normalizeAppearanceColors(value: unknown): AppearanceColors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const normalized: Record<string, string> = {}
  for (const role of ['action', 'selection', 'tint']) {
    const color = (value as Record<string, unknown>)[role]
    if (typeof color !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color.trim())) return null
    const hex = color.trim().toLowerCase()
    normalized[role] = hex.length === 4 ? `#${[...hex.slice(1)].map((channel) => channel + channel).join('')}` : hex
  }
  return normalized as AppearanceColors
}

function mix(first: string, second: string, amount: number) {
  return `#${[1, 3, 5].map((offset) => Math.round(
    Number.parseInt(first.slice(offset, offset + 2), 16) * (1 - amount)
    + Number.parseInt(second.slice(offset, offset + 2), 16) * amount,
  ).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string) {
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

function contrast(first: string, second: string) {
  const a = luminance(first)
  const b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** 保留所选色相，只调整明度；有限二分且按最终 8-bit 色值校验，避免边界舍入跌破可读性。 */
function readable(seed: string, backgrounds: string[], target: string, minimum: number) {
  const passes = (color: string) => backgrounds.every((background) => contrast(color, background) >= minimum)
  if (passes(seed)) return seed
  let low = 0
  let high = 1
  for (let iteration = 0; iteration < 16; iteration += 1) {
    const middle = (low + high) / 2
    if (passes(mix(seed, target, middle))) high = middle
    else low = middle
  }
  return mix(seed, target, high)
}

/** 通用内容前景校准：支持主题包的三位色值，并选择对该背景更清晰的明度方向。 */
export function readableForegroundColor(seed: string, background: string, minimum = 4.6) {
  const expand = (color: string) => color.length === 4 ? `#${[...color.slice(1)].map((digit) => digit + digit).join('')}` : color
  if (![seed, background].every((color) => /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color))) return seed
  const surface = expand(background)
  const target = contrast('#ffffff', surface) > contrast('#000000', surface) ? '#ffffff' : '#000000'
  return readable(expand(seed), [surface], target, minimum)
}

/** 用户输入是色彩意向；中性色调限于低比例混合，填充、文字和选中面分别生成，危险色保留原角色。 */
export function createAppearanceTokens(colors: AppearanceColors): Record<string, string> {
  const tokens: Record<string, string> = {}
  for (const theme of ['light', 'dark'] as const) {
    const dark = theme === 'dark'
    const canvas = mix(dark ? '#141416' : '#f5f5f7', colors.tint, dark ? 0.045 : 0.025)
    const raised = mix(dark ? '#1c1c1e' : '#fafafb', colors.tint, 0.035)
    const surface = mix(dark ? '#242426' : '#ffffff', colors.tint, dark ? 0.04 : 0.012)
    const muted = mix(dark ? '#2e2e31' : '#f0f0f2', colors.tint, 0.035)
    const selectedBg = mix(surface, colors.selection, dark ? 0.14 : 0.09)
    const actionSoft = mix(surface, colors.action, dark ? 0.14 : 0.09)
    const backgrounds = [canvas, raised, surface, muted, selectedBg, actionSoft]
    const textTarget = dark ? '#ffffff' : '#000000'
    const actionText = readable(colors.action, backgrounds, textTarget, 7)
    const selected = readable(colors.selection, backgrounds, textTarget, 7)
    const fill = (seed: string, minimum: number, canvasMinimum: number) => {
      const color = readable(seed, ['#ffffff'], '#000000', minimum)
      // 深色下纯黑不能成为消失在画布里的按钮；同时保留白字与周围画布两侧的反差。
      return dark ? readable(color, [canvas], '#ffffff', canvasMinimum) : color
    }
    const values: Record<string, string> = {
      canvas, 'canvas-raised': raised, surface, 'surface-muted': muted,
      'surface-sidebar': raised, 'surface-toolbar': surface,
      'functional-glass': surface, 'surface-popover': surface,
      // 显式应用默认色应保持原有填充，最低反差沿用产品默认色的真实基准。
      'action-primary': fill(colors.action, dark ? 4.9 : contrast(DEFAULT_APPEARANCE_COLORS.action, '#ffffff'), 3),
      'action-hover': fill(mix(colors.action, '#ffffff', 0.08), 4.65, 3.2),
      'action-pressed': fill(mix(colors.action, '#000000', 0.10), 6, 2.5),
      'action-on-soft': actionText, 'action-soft': actionSoft, 'focus-ring': actionText,
      brand: selected, 'brand-soft': selectedBg, selected, 'selected-bg': selectedBg,
      'text-selection': selectedBg,
    }
    for (const [role, color] of Object.entries(values)) tokens[`--user-appearance-${role}-${theme}`] = color
  }
  return tokens
}

/** 预览局部重绑组件别名；根上的别名已经解析，单独覆盖子元素的输入变量不会重新着色。 */
export function appearancePreviewStyle(colors: AppearanceColors | null, theme: 'light' | 'dark'): Record<string, string> {
  const tokens = colors ? createAppearanceTokens(colors) : {}
  // 未应用的默认预览独立于全页自定义色；单测逐角色核对语义色板，避免再次漂移。
  const defaults: Record<string, [string, string]> = {
    'action-primary': [DEFAULT_APPEARANCE_COLORS.action, DEFAULT_APPEARANCE_COLORS.action], 'action-hover': ['#c60018', '#c60018'],
    'action-pressed': ['#bb0014', '#bb0014'], selected: [DEFAULT_APPEARANCE_COLORS.selection, '#ff8a9c'],
    'selected-bg': ['#f1f1f3', '#303033'], surface: ['#ffffff', '#282828'],
  }
  const aliases: Record<string, string> = {
    'action-primary': 'accent', 'action-hover': 'accent-hover', 'action-pressed': 'accent-pressed',
    selected: 'selected', 'selected-bg': 'selected-soft', surface: 'surface',
  }
  return Object.fromEntries(Object.entries(aliases).map(([role, alias]) => [
    `--apple-${alias}`, tokens[`--user-appearance-${role}-${theme}`] ?? defaults[role][theme === 'dark' ? 1 : 0],
  ]))
}