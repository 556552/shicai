import { describe, expect, it } from 'vitest'
import { backupPreviewCounts, restorePreviewDescription } from './modules/backupPreview'

describe('backup restore preview', () => {
  it('distinguishes a legacy backup from an explicitly empty personal knowledge snapshot', () => {
    const context = { data: null, backgroundSummary: { total: 0 } }
    expect(restorePreviewDescription({ groups: [] } as never, 'old.json', context)).toContain('当前服务端个人知识将保留')
    expect(restorePreviewDescription({ groups: [], personalKnowledge: [] } as never, 'new.json', context)).toContain('服务端个人知识将按备份恢复，共 0 条')
    expect(restorePreviewDescription({ groups: [], personalKnowledge: [{ kind: 'ai', entries: [{ id: 'custom:1' }] }] } as never, 'new.json', context)).toContain('共 1 条')
  })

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
