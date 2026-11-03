import { normalizedWeight, timeValue, type QuoteItem, type QuotePage, type QuoteSortMode } from './appSupport'
import type { OfflineEditQueueEntry } from './offlineEditQueue'

export type OfflineQuotePatch = Partial<Pick<QuotePage['items'][number],
  'value' | 'enabled' | 'weight' | 'pinned' | 'tags'
>>

/** 当前作用域的待同步编辑只覆盖展示字段，不改变分页身份、revision 或统计元数据。 */
export function offlineQuotePatches(entries: readonly OfflineEditQueueEntry[]) {
  const patches = new Map<number, OfflineQuotePatch>()
  for (const entry of entries) {
    if (entry.target !== 'quote' || entry.command !== 'update_quote') continue
    const id = Number(entry.payload.id)
    if (!Number.isSafeInteger(id) || id <= 0) continue
    const patch: OfflineQuotePatch = { ...patches.get(id) }
    if (typeof entry.payload.value === 'string') patch.value = entry.payload.value
    if (typeof entry.payload.enabled === 'boolean') patch.enabled = entry.payload.enabled
    if (Number.isFinite(entry.payload.weight)) patch.weight = Number(entry.payload.weight)
    if (typeof entry.payload.pinned === 'boolean') patch.pinned = entry.payload.pinned
    if (Array.isArray(entry.payload.tags) && entry.payload.tags.every((tag) => typeof tag === 'string')) {
      patch.tags = entry.payload.tags
    }
    patches.set(id, patch)
  }
  return patches
}

/** 与服务端分页顺序一致：先置顶，再按所选字段，最后以 ID 保证同秒新增也稳定。 */
export function compareQuoteItems(left: QuoteItem, right: QuoteItem, sortMode: QuoteSortMode) {
  const pinnedOrder = Number(right.pinned) - Number(left.pinned)
  if (pinnedOrder) return pinnedOrder
  if (sortMode === 'created_desc') return timeValue(right.createdAt) - timeValue(left.createdAt) || right.id - left.id
  if (sortMode === 'weight_desc' || sortMode === 'weight_asc') {
    const weightOrder = normalizedWeight(left.weight) - normalizedWeight(right.weight)
    if (weightOrder) return sortMode === 'weight_asc' ? weightOrder : -weightOrder
  }
  return timeValue(right.updatedAt) - timeValue(left.updatedAt) || right.id - left.id
}

export function applyOfflineQuotePatches(
  items: readonly QuotePage['items'][number][],
  patches: ReadonlyMap<number, OfflineQuotePatch>,
  sortMode: QuoteSortMode,
) {
  if (!patches.size) return items
  return items.map((item) => {
    const patch = patches.get(item.id)
    return patch ? { ...item, ...patch } : item
  }).sort((left, right) => compareQuoteItems(left, right, sortMode))
}

export function validQuotePage(page: QuotePage, groupId: number) {
  const itemIds = new Set<number>()
  return Boolean(
    Array.isArray(page?.items)
    && Number.isSafeInteger(page.total)
    && page.total >= 0
    && Number.isSafeInteger(page.limit)
    && page.limit > 0
    && Number.isSafeInteger(page.offset)
    && page.offset >= 0
    && page.items.length <= page.limit
    && page.offset + page.items.length <= page.total
    && typeof page.hasMore === 'boolean'
    && (page.nextCursor === undefined || typeof page.nextCursor === 'string')
    && Number.isSafeInteger(page.groupTotal)
    && page.groupTotal >= 0
    && (page.offset > 0 || page.groupTotal >= page.total)
    && Number.isSafeInteger(page.enabledCount)
    && page.enabledCount >= 0
    && Number.isFinite(page.totalWeight)
    && page.totalWeight >= 0
    && Number.isSafeInteger(page.pinnedCount)
    && page.pinnedCount >= 0
    && Array.isArray(page.tags)
    && page.tags.every((tag) => typeof tag === 'string')
    && page.items.every((item) => {
      if (!Number.isSafeInteger(item.id) || item.id <= 0 || itemIds.has(item.id)) return false
      itemIds.add(item.id)
      return item.groupId === groupId
        && Number.isSafeInteger(item.revision)
        && item.revision > 0
        && typeof item.value === 'string'
        && (item.tags === undefined || (Array.isArray(item.tags) && item.tags.every((tag) => typeof tag === 'string')))
        && typeof item.enabled === 'boolean'
        && Number.isFinite(item.weight)
        && item.weight >= 0
        && typeof item.pinned === 'boolean'
        && Number.isFinite(item.clickCount)
        && item.clickCount >= 0
    }),
  )
}

export function quotePageProgresses(current: QuotePage, next: QuotePage, seenCursors: ReadonlySet<string> = new Set()) {
  const loadedIds = new Set(current.items.map((item) => item.id))
  const previousCursors = new Set(seenCursors)
  if (current.nextCursor) previousCursors.add(current.nextCursor)
  return !next.items.some((item) => loadedIds.has(item.id))
    && next.offset > current.offset
    && (!next.hasMore || next.items.length > 0)
    && (!next.nextCursor || !previousCursors.has(next.nextCursor))
}