import type { AppData, QuoteItem } from './appSupport'
import type { QuoteSpotlightMode } from './quoteSpotlightPreferences'

export function localQuoteDayKey(date = new Date()) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function quoteWeight(item: Pick<QuoteItem, 'weight'>) {
  const weight = Number(item.weight)
  return Number.isFinite(weight) && weight > 0 ? weight : 0
}

function stableFraction(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) / 4294967296
}

/** 使用本地日期和语录库生成稳定的加权结果，同一天内不因刷新页面变化。 */
export function dailyWeightedQuote(items: QuoteItem[], dayKey: string, groupId: number | null) {
  const candidates = items
    .filter((item) => item.enabled && item.value.trim() && quoteWeight(item) > 0)
    .sort((left, right) => left.id - right.id)
  if (!candidates.length) return null
  const totalWeight = candidates.reduce((total, item) => total + quoteWeight(item), 0)
  let threshold = stableFraction(`${dayKey}:${groupId ?? 'none'}`) * totalWeight
  for (const item of candidates) {
    threshold -= quoteWeight(item)
    if (threshold < 0) return item
  }
  return candidates[candidates.length - 1]
}

/** 随机刷新时优先排除最近已读内容，候选不足时自动回退到完整权重池。 */
export function nextWeightedQuote(
  items: QuoteItem[],
  recentIds: ReadonlySet<number>,
  random: () => number = Math.random,
) {
  const enabled = items.filter((item) => item.enabled && item.value.trim() && quoteWeight(item) > 0)
  if (!enabled.length) return null
  const fresh = enabled.filter((item) => !recentIds.has(item.id))
  const candidates = fresh.length ? fresh : enabled
  const totalWeight = candidates.reduce((total, item) => total + quoteWeight(item), 0)
  let threshold = Math.min(0.999999999999, Math.max(0, random())) * totalWeight
  for (const item of candidates) {
    threshold -= quoteWeight(item)
    if (threshold < 0) return item
  }
  return candidates[candidates.length - 1]
}

type SpotlightPicker = (payload: {
  groupId: number
  mode: QuoteSpotlightMode
  dayKey: string
  recentIds: number[]
  fixedQuoteId: number | null
}) => Promise<QuoteItem | null>

function usableQuote(value: QuoteItem | null) {
  return Boolean(value && Number.isSafeInteger(value.id) && value.id > 0 && value.value?.trim())
}

/** 后端覆盖超大库；离线或旧服务端自动回退到已载入候选。 */
export async function resolve(options: {
  fixedItems: QuoteItem[]
  fixedQuoteId: number | null
  groupId: number
  mode: QuoteSpotlightMode
  pickQuote: SpotlightPicker
  recentIds: number[]
  selectableItems: QuoteItem[]
}) {
  const dayKey = localQuoteDayKey()
  try {
    const quote = await options.pickQuote({
      groupId: options.groupId,
      mode: options.mode,
      dayKey,
      recentIds: options.recentIds,
      fixedQuoteId: options.fixedQuoteId,
    })
    if (quote && !usableQuote(quote)) throw new Error('语录响应无效')
    return { fixedMissing: !quote && options.mode === 'fixed', quote }
  } catch {
    const quote = options.mode === 'fixed'
      ? options.fixedItems.find((item) => item.id === options.fixedQuoteId) ?? null
      : options.mode === 'random'
        ? nextWeightedQuote(options.selectableItems, new Set(options.recentIds))
        : dailyWeightedQuote(options.selectableItems, dayKey, options.groupId)
    // 后端不可达时，本地缓存不完整，不能据此清掉跨设备固定偏好。
    return { fixedMissing: false, quote }
  }
}

export function cache(data: AppData | null, quote: QuoteItem) {
  if (!data) return data
  const index = data.quoteItems.findIndex((item) => item.id === quote.id)
  if (index < 0) return { ...data, quoteItems: [...data.quoteItems, quote] }
  const quoteItems = data.quoteItems.slice()
  quoteItems[index] = quote
  return { ...data, quoteItems }
}
