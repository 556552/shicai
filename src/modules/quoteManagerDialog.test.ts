import { describe, expect, it } from 'vitest'
import type { QuoteItem, QuotePage, QuoteSortMode } from './appSupport'
import type { OfflineEditQueueEntry } from './offlineEditQueue'
import {
  applyOfflineQuotePatches,
  compareQuoteItems,
  offlineQuotePatches,
  quotePageProgresses,
  validQuotePage,
  type OfflineQuotePatch,
} from './quoteManagerPagination'

function quote(id: number, groupId = 7): QuoteItem {
  return {
    id,
    revision: 1,
    groupId,
    value: `语录 ${id}`,
    tags: [],
    enabled: true,
    weight: 1,
    pinned: false,
    clickCount: 0,
    lastClickedAt: null,
    createdAt: '',
    updatedAt: '',
  }
}

function page(items: QuoteItem[], options: Partial<QuotePage> = {}): QuotePage {
  return {
    items,
    total: items.length,
    limit: 120,
    offset: 0,
    hasMore: false,
    groupTotal: items.length,
    enabledCount: items.length,
    totalWeight: items.length,
    pinnedCount: 0,
    tags: [],
    ...options,
  }
}

describe('quote manager ordering', () => {
  const items = [
    [true, 1, 3, 1], [true, 2, 2, 3], [true, 2, 1, 3],
    [false, 3, 1, 1], [false, 2, 3, 3], [false, 3, 1, 1],
  ].map(([pinned, createdDay, updatedDay, weight], index) => ({
    ...quote(index + 1), pinned: Boolean(pinned), weight: Number(weight),
    createdAt: `2026-10-0${createdDay} 10:00:00`, updatedAt: `2026-10-0${updatedDay} 10:00:00`,
  }))

  it.each<[QuoteSortMode, number[]]>([
    ['created_desc', [3, 2, 1, 6, 4, 5]],
    ['updated_desc', [1, 2, 3, 5, 6, 4]],
    ['weight_desc', [2, 3, 1, 5, 6, 4]],
    ['weight_asc', [1, 2, 3, 6, 4, 5]],
    ['pinned_first', [1, 2, 3, 5, 6, 4]],
  ])('keeps pins first and stable ties for %s', (sortMode, ids) => {
    expect([...items].sort((left, right) => compareQuoteItems(left, right, sortMode)).map((item) => item.id)).toEqual(ids)
  })

  it('moves pending pins and unpins immediately without mutating server rows', () => {
    const serverItems = [...items].sort((left, right) => compareQuoteItems(left, right, 'created_desc'))
    const patches = new Map<number, OfflineQuotePatch>([[3, { pinned: false }], [5, { pinned: true }]])
    const patched = applyOfflineQuotePatches(serverItems, patches, 'created_desc')
    expect(patched.map((item) => item.id)).toEqual([5, 2, 1, 6, 4, 3])
    expect(serverItems.map((item) => item.id)).toEqual([3, 2, 1, 6, 4, 5])
    expect(items[2].pinned).toBe(true)
    expect(items[4].pinned).toBe(false)
    expect(patched.every((item) => item.revision === 1)).toBe(true)
  })
})

describe('quote manager pagination guards', () => {
  it('rejects malformed totals and items from another quote group', () => {
    expect(validQuotePage(page([quote(1)]), 7)).toBe(true)
    expect(validQuotePage(page([quote(1, 8)]), 7)).toBe(false)
    expect(validQuotePage(page([quote(1)], { total: 1.5 }), 7)).toBe(false)
    expect(validQuotePage(page([quote(1), quote(1)]), 7)).toBe(false)
    expect(validQuotePage(page([{ ...quote(1), revision: 0 }]), 7)).toBe(false)
    expect(validQuotePage(page([quote(1)], { total: 1, groupTotal: 0 }), 7)).toBe(false)
  })

  it('overlays current offline edits on paginated quote rows without changing their revision', () => {
    const serverQuote = quote(2)
    const entry = {
      id: 'offline-request',
      scope: 'current-scope',
      compactKey: 'current-scope|update_quote:quote:2',
      target: 'quote',
      command: 'update_quote',
      payload: {
        id: 2,
        value: '离线修改',
        enabled: false,
        weight: 2.5,
        pinned: true,
      },
      description: '语录编辑',
      entityKey: 'quote:2',
      expectedRevision: 1,
      status: 'pending',
      createdAt: '',
      updatedAt: '',
      attemptCount: 0,
      lastAttemptAt: null,
      errorMessage: null,
      serverRevision: null,
    } satisfies OfflineEditQueueEntry

    const [patched] = applyOfflineQuotePatches([serverQuote], offlineQuotePatches([entry]), 'created_desc')

    expect(patched).toMatchObject({
      id: 2,
      revision: 1,
      value: '离线修改',
      enabled: false,
      weight: 2.5,
      pinned: true,
    })
    expect(serverQuote.value).toBe('语录 2')
  })

  it('rejects duplicate, empty and repeated-cursor continuation pages', () => {
    const current = page([quote(1)], { hasMore: true, nextCursor: 'next', total: 3 })

    expect(quotePageProgresses(current, page([quote(2)], { nextCursor: 'last', offset: 1 }))).toBe(true)
    expect(quotePageProgresses(current, page([quote(1)]))).toBe(false)
    expect(quotePageProgresses(current, page([], { hasMore: true }))).toBe(false)
    expect(quotePageProgresses(current, page([quote(2)], { hasMore: true, nextCursor: 'next', offset: 1 }))).toBe(false)
    expect(quotePageProgresses(
      current,
      page([quote(2)], { hasMore: true, nextCursor: 'older', offset: 1 }),
      new Set(['older']),
    )).toBe(false)
  })

  it('requires a cursor-less continuation page to advance its offset', () => {
    const current = page([quote(1)], { hasMore: true, total: 3 })
    const second = page([quote(2)], { hasMore: true, offset: 1, total: 3 })

    expect(quotePageProgresses(current, page([quote(2)], { offset: 0 }))).toBe(false)
    expect(quotePageProgresses(current, second)).toBe(true)
    expect(quotePageProgresses(second, page([quote(3)], { offset: 1, total: 3 }))).toBe(false)
    expect(quotePageProgresses(second, page([quote(3)], { offset: 2, total: 3 }))).toBe(true)
  })
})