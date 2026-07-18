import type { QuoteItem } from './appSupport'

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
