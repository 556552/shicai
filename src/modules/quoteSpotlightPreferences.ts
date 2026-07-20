export type QuoteSpotlightMode = 'daily' | 'random' | 'fixed'
export type QuoteSpotlightVisibility = 'auto' | 'compact' | 'hidden'

export type QuoteSpotlightPreference = {
  fixedQuoteId: number | null
  mode: QuoteSpotlightMode
  selectedGroupId: number | null
  updatedAt: string | null
  visibility: QuoteSpotlightVisibility
}

export const QUOTE_SPOTLIGHT_PREFERENCE_KEY = 'random-token-studio:quote-spotlight:v1'

export const DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE: QuoteSpotlightPreference = Object.freeze({
  fixedQuoteId: null,
  mode: 'daily',
  selectedGroupId: null,
  updatedAt: null,
  visibility: 'auto',
})

export const QUOTE_SPOTLIGHT_MODE_OPTIONS = [
  { value: 'daily' as const, label: '今日' },
  { value: 'random' as const, label: '随机' },
  { value: 'fixed' as const, label: '固定' },
]

export function quoteSpotlightModeLabel(mode: QuoteSpotlightMode) {
  if (mode === 'fixed') return '固定展示'
  if (mode === 'random') return '随机浏览'
  return '今日语录'
}

const QUOTE_SPOTLIGHT_MODES = new Set<QuoteSpotlightMode>(['daily', 'random', 'fixed'])
const QUOTE_SPOTLIGHT_VISIBILITIES = new Set<QuoteSpotlightVisibility>(['auto', 'compact', 'hidden'])

function positiveId(value: unknown) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function isoDate(value: unknown) {
  return typeof value === 'string' && value.length <= 40 ? value : null
}

export function normalizeQuoteSpotlightPreference(value: unknown): QuoteSpotlightPreference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE }
  const source = value as Partial<QuoteSpotlightPreference>
  return {
    fixedQuoteId: positiveId(source.fixedQuoteId),
    mode: QUOTE_SPOTLIGHT_MODES.has(source.mode as QuoteSpotlightMode)
      ? source.mode as QuoteSpotlightMode
      : DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE.mode,
    selectedGroupId: positiveId(source.selectedGroupId),
    updatedAt: isoDate(source.updatedAt),
    visibility: QUOTE_SPOTLIGHT_VISIBILITIES.has(source.visibility as QuoteSpotlightVisibility)
      ? source.visibility as QuoteSpotlightVisibility
      : DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE.visibility,
  }
}

export function readQuoteSpotlightPreference() {
  if (typeof window === 'undefined') return { ...DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE }
  try {
    return normalizeQuoteSpotlightPreference(JSON.parse(window.localStorage.getItem(QUOTE_SPOTLIGHT_PREFERENCE_KEY) ?? 'null'))
  } catch {
    return { ...DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE }
  }
}

export function writeQuoteSpotlightPreference(preference: QuoteSpotlightPreference) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      QUOTE_SPOTLIGHT_PREFERENCE_KEY,
      JSON.stringify(normalizeQuoteSpotlightPreference(preference)),
    )
  } catch {
    // 本机偏好写入失败不应影响语录的浏览和管理。
  }
}
