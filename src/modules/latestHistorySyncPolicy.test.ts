import { describe, expect, it } from 'vitest'
import { decideLatestHistorySync } from './latestHistorySyncPolicy'

describe('decideLatestHistorySync', () => {
  it('keeps a live generation instead of wiping it', () => {
    expect(decideLatestHistorySync({
      alreadyLoadedGroupId: 4,
      hasCurrentResult: true,
      hasLatestHistory: false,
      selectedGroupId: 4,
    })).toBe('skip')
  })

  it('restores the latest history when the current result is empty', () => {
    expect(decideLatestHistorySync({
      alreadyLoadedGroupId: 4,
      hasCurrentResult: false,
      hasLatestHistory: true,
      selectedGroupId: 4,
    })).toBe('restore')
  })

  it('does not clear again after an empty first load', () => {
    expect(decideLatestHistorySync({
      alreadyLoadedGroupId: 4,
      hasCurrentResult: false,
      hasLatestHistory: false,
      selectedGroupId: 4,
    })).toBe('skip')
  })
})
