import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE,
  normalizeQuoteSpotlightPreference,
  readQuoteSpotlightPreference,
  writeQuoteSpotlightPreference,
} from './quoteSpotlightPreferences'
import { newerQuoteSpotlightPreference } from './quoteSpotlightSync'
import { dailyWeightedQuote, localQuoteDayKey, nextWeightedQuote, resolve } from './quoteSpotlightSelection'
import type { QuoteItem } from './appSupport'

const quotes: QuoteItem[] = [
  { id: 1, revision: 1, groupId: 2, value: '第一条', tags: [], enabled: true, weight: 1, pinned: false, clickCount: 0, lastClickedAt: null, createdAt: '', updatedAt: '' },
  { id: 2, revision: 1, groupId: 2, value: '第二条', tags: [], enabled: true, weight: 3, pinned: false, clickCount: 0, lastClickedAt: null, createdAt: '', updatedAt: '' },
  { id: 3, revision: 1, groupId: 2, value: '已停用', tags: [], enabled: false, weight: 100, pinned: false, clickCount: 0, lastClickedAt: null, createdAt: '', updatedAt: '' },
]

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('quote spotlight preferences', () => {
  it('normalizes unsafe stored values to public defaults', () => {
    expect(normalizeQuoteSpotlightPreference({ mode: 'unknown', visibility: 'wide', selectedGroupId: -2 })).toEqual(
      DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE,
    )
  })

  it('persists a valid preference without making storage mandatory', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
    const preference = {
      fixedQuoteId: 2,
      mode: 'fixed' as const,
      selectedGroupId: 2,
      updatedAt: '2026-07-18T08:00:00.000Z',
      visibility: 'compact' as const,
    }
    writeQuoteSpotlightPreference(preference)
    expect(readQuoteSpotlightPreference()).toEqual(preference)
  })

  it('resolves device conflicts with the most recently changed preference', () => {
    const local = { ...DEFAULT_QUOTE_SPOTLIGHT_PREFERENCE, updatedAt: '2026-07-18T08:00:00.000Z' }
    const remote = { ...local, mode: 'random' as const, updatedAt: '2026-07-18T09:00:00.000Z' }
    expect(newerQuoteSpotlightPreference(local, remote)).toBe(remote)
    expect(newerQuoteSpotlightPreference(remote, local)).toBe(remote)
  })

  it('keeps the daily quote stable and respects enabled weights', () => {
    const first = dailyWeightedQuote(quotes, '2026-07-18', 2)
    const second = dailyWeightedQuote([...quotes].reverse(), '2026-07-18', 2)
    expect(first?.id).toBe(second?.id)
    expect(first?.enabled).toBe(true)
    expect(localQuoteDayKey(new Date(2026, 6, 8))).toBe('2026-07-08')
  })

  it('avoids recent quotes until the candidate pool is exhausted', () => {
    expect(nextWeightedQuote(quotes, new Set([1]), () => 0)?.id).toBe(2)
    expect(nextWeightedQuote(quotes, new Set([1, 2]), () => 0)?.id).toBe(1)
  })

  it('keeps a server fallback quote when the selected group is empty', async () => {
    const fallback = { ...quotes[0], groupId: 9, value: '回退语录' }
    const result = await resolve({
      fixedItems: [],
      fixedQuoteId: null,
      groupId: 2,
      mode: 'random',
      pickQuote: () => Promise.resolve(fallback),
      recentIds: [],
      selectableItems: [],
    })
    expect(result.quote?.id).toBe(1)
    expect(result.quote?.groupId).toBe(9)
    expect(result.fixedMissing).toBe(false)
  })

  it('keeps zero-weight enabled quotes fixed but excludes them from random selection', async () => {
    const zeroWeight = { ...quotes[0], weight: 0 }
    const fixed = await resolve({
      fixedItems: [zeroWeight],
      fixedQuoteId: zeroWeight.id,
      groupId: 2,
      mode: 'fixed',
      pickQuote: () => Promise.reject(new Error('offline')),
      recentIds: [],
      selectableItems: [],
    })
    const random = nextWeightedQuote([zeroWeight], new Set(), () => 0)

    expect(fixed.quote?.id).toBe(zeroWeight.id)
    expect(fixed.fixedMissing).toBe(false)
    expect(random).toBeNull()
  })

  it('does not clear an uncached fixed preference while the backend is unreachable', async () => {
    const result = await resolve({
      fixedItems: [],
      fixedQuoteId: 999,
      groupId: 2,
      mode: 'fixed',
      pickQuote: () => Promise.reject(new Error('offline')),
      recentIds: [],
      selectableItems: quotes,
    })

    expect(result).toEqual({ fixedMissing: false, quote: null })
  })
})
