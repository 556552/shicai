import { describe, expect, it } from 'vitest'
import {
  normalizeGlobalSearchModePreference,
  normalizeRecentSearches,
  normalizeSavedSearches,
} from './modules/useGlobalSearch'

describe('global search storage normalization', () => {
  it('drops structured values instead of displaying object placeholders', () => {
    expect(normalizeRecentSearches([' 正常 ', { query: '异常' }, null, 12])).toEqual(['正常', '12'])
    expect(normalizeSavedSearches([
      { id: {}, name: {}, query: ' 安全搜索 ', createdAt: [] },
      { id: 'bad', query: { nested: true } },
    ])).toEqual([
      expect.objectContaining({
        name: '安全搜索',
        query: '安全搜索',
      }),
    ])
  })

  it('normalizes persisted retrieval modes without accepting arbitrary values', () => {
    expect(normalizeGlobalSearchModePreference('hybrid')).toBe('hybrid')
    expect(normalizeGlobalSearchModePreference('semantic')).toBe('semantic')
    expect(normalizeGlobalSearchModePreference({ mode: 'lexical' })).toBe('auto')
    expect(normalizeGlobalSearchModePreference('unknown')).toBe('auto')
  })
})
