import { normalizeShotPackId } from '../../shared/shotGrammar.mjs'

export type ActionCounterEffectPreferences = {
  pack: string
  durationMs: number
  showQuotes: boolean
}

export const DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES: Readonly<ActionCounterEffectPreferences> = Object.freeze({
  pack: 'spider-quotes',
  durationMs: 4_800,
  showQuotes: true,
})

export function normalizeActionCounterEffectPreferences(value: unknown): ActionCounterEffectPreferences {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<ActionCounterEffectPreferences>
    : {}
  const duration = source.durationMs
  return {
    pack: normalizeShotPackId(source.pack) || DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES.pack,
    durationMs: typeof duration === 'number' && Number.isFinite(duration) && duration > 0
      ? Math.min(10_000, Math.max(1_200, Math.round(duration)))
      : DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES.durationMs,
    showQuotes: source.showQuotes !== false,
  }
}

export function actionCounterEffectPreferencesKey(scopeType: string, scopeKey: string) {
  // 分别编码作用域两段，避免名称中的冒号或斜杠串用其他计数器的偏好。
  return `random-token-studio:action-counter-effect:v1:${encodeURIComponent(scopeType)}:${encodeURIComponent(scopeKey)}`
}

export function readActionCounterEffectPreferences(key: string): ActionCounterEffectPreferences {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(key)
      if (raw && raw.length <= 4_096) {
        const stored: unknown = JSON.parse(raw)
        if (stored && typeof stored === 'object' && !Array.isArray(stored) && 'version' in stored && stored.version === 1) {
          return normalizeActionCounterEffectPreferences(stored)
        }
      }
    } catch {
      // 禁用存储或旧数据损坏时仍能使用默认效果。
    }
  }
  return { ...DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES }
}

export function writeActionCounterEffectPreferences(key: string, value: unknown): boolean {
  if (typeof window === 'undefined') return false
  try {
    // 只记忆展台选项；素材地址、字幕文案等仍由当前配置提供。
    window.localStorage.setItem(key, JSON.stringify({ version: 1, ...normalizeActionCounterEffectPreferences(value) }))
    return true
  } catch {
    return false
  }
}

export function actionCounterEffectRenderConfig(preference: ActionCounterEffectPreferences): {
  pack: string
  durationMs: number
  quotes: false | undefined
} {
  const { pack, durationMs, showQuotes } = normalizeActionCounterEffectPreferences(preference)
  return { pack, durationMs, quotes: showQuotes ? undefined : false }
}