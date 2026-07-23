import { describe, expect, it } from 'vitest'
import { backupPreviewCounts, restorePreviewDescription } from './modules/backupPreview'

describe('backup restore preview', () => {
  it('summarizes malformed imported JSON without crashing before confirmation', () => {
    const backup = {
      groups: [null, { items: [null, { assets: [{}] }] }],
      quoteGroups: [{ items: [null, { value: '语录' }] }],
      history: [],
      warnings: 'not-an-array',
    }

    expect(backupPreviewCounts(backup as never)).toMatchObject({
      materialGroups: 1,
      materialItems: 1,
      materialAssets: 1,
      quoteGroups: 1,
      quoteItems: 1,
    })
    expect(() => restorePreviewDescription(backup as never, 'broken.json', {
      data: null,
      backgroundSummary: { total: 0 },
    })).not.toThrow()
    expect(() => backupPreviewCounts(null as never)).not.toThrow()
  })
})
