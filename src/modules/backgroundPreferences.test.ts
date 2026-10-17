import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BackgroundAsset } from './backgrounds'
import {
  BACKGROUND_SELECTION_KEY,
  backgroundSelectionMatches,
  normalizeBackgroundSelection,
  readBackgroundSelection,
  writeBackgroundSelection,
} from './backgroundPreferences'

afterEach(() => vi.unstubAllGlobals())

function storage() {
  const values = new Map<string, string>()
  vi.stubGlobal('window', { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } })
  return values
}

describe('fixed background preferences', () => {
  it('restores only the selected ID and content fingerprint in the same scope', () => {
    const values = storage()
    writeBackgroundSelection('account-a:dataset-a', { id: 7, contentHash: 'image-sha256' })
    expect(readBackgroundSelection('account-a:dataset-a')).toEqual({ id: 7, contentHash: 'image-sha256' })
    expect(readBackgroundSelection('account-b:dataset-a')).toBeNull()
    expect(readBackgroundSelection('account-a:dataset-b')).toBeNull()
    expect(JSON.parse(values.get(BACKGROUND_SELECTION_KEY)!)).toEqual({
      scope: 'account-a:dataset-a', selection: { id: 7, contentHash: 'image-sha256' },
    })
  })

  it('clears the previous session without clearing a newer session selection', () => {
    storage()
    writeBackgroundSelection('account-a', { id: 7, contentHash: 'a' })
    writeBackgroundSelection('account-b', { id: 8, contentHash: 'b' })
    writeBackgroundSelection('account-a', null)
    expect(readBackgroundSelection('account-b')).toEqual({ id: 8, contentHash: 'b' })
    writeBackgroundSelection('account-b', null)
    expect(readBackgroundSelection('account-b')).toBeNull()
  })

  it('rejects corrupt storage, invalid IDs and oversized content fingerprints', () => {
    const values = storage()
    values.set(BACKGROUND_SELECTION_KEY, '{bad-json')
    expect(readBackgroundSelection('account-a')).toBeNull()
    for (const value of [null, [], {}, { id: 0, contentHash: 'a' }, { id: 1.5, contentHash: 'a' },
      { id: 1, contentHash: '' }, { id: 1, contentHash: 'a'.repeat(257) }]) {
      expect(normalizeBackgroundSelection(value)).toBeNull()
    }
  })

  it('requires both ID and content identity after a deleted asset ID is reused', () => {
    const selection = { id: 7, contentHash: 'original' }
    expect(backgroundSelectionMatches(selection, null)).toBe(false)
    expect(backgroundSelectionMatches(selection, { id: 7, contentHash: 'replacement' } as BackgroundAsset)).toBe(false)
    expect(backgroundSelectionMatches(selection, { ...selection, enabled: false, weight: 0 } as BackgroundAsset)).toBe(true)
  })

  it('keeps selection usable when browser storage is blocked', () => {
    vi.stubGlobal('window', { localStorage: {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    } })
    expect(readBackgroundSelection('account-a')).toBeNull()
    expect(() => writeBackgroundSelection('account-a', { id: 7, contentHash: 'a' })).not.toThrow()
  })
})