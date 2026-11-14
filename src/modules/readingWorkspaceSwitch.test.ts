import { describe, expect, it } from 'vitest'
import { readingWorkspaceMatches, withReadingInsights, type ReadingWorkspace } from './reading'

function workspace(itemId: number, summary = ''): ReadingWorkspace {
  return {
    itemId,
    textLength: 10,
    insightsStale: true,
    state: {
      status: 'reading',
      progress: 0.2,
      positionOffset: 4,
      positionLabel: '前文',
      summary,
      reviewQuestions: [],
      insightsHash: null,
      lastReadAt: null,
      completedAt: null,
      updatedAt: null,
    },
    annotations: [],
  }
}

describe('reading workspace item switch', () => {
  it('does not treat another item workspace as current', () => {
    expect(readingWorkspaceMatches(workspace(1), 2)).toBe(false)
    expect(readingWorkspaceMatches(workspace(2), 2)).toBe(true)
    expect(readingWorkspaceMatches(null, 2)).toBe(false)
  })

  it('does not copy generated insights onto a different item', () => {
    const current = workspace(2, '第二篇')
    expect(withReadingInsights(current, 1, { summary: '第一篇摘要', reviewQuestions: ['问'] })).toBe(current)
    expect(withReadingInsights(current, 2, { summary: '新摘要', reviewQuestions: ['问'] })?.state.summary).toBe('新摘要')
  })
})
