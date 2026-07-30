import { describe, expect, it } from 'vitest'
import { materialSourceDetails } from './importTaskSupport'
import { materialSourceDetailLabel } from './materialDetailDialog'

describe('material source details', () => {
  it('does not duplicate the import session id already present in source metadata', () => {
    const details = materialSourceDetails({
      importSessionId: 7,
      sourceMeta: { importSessionId: 7, sourceLabel: '文本导入' },
    })

    expect(details).toEqual([
      { key: 'importSessionId', value: '7' },
      { key: 'sourceLabel', value: '文本导入' },
    ])
  })

  it('uses readable labels for known metadata and preserves extension keys', () => {
    expect(materialSourceDetailLabel('sourceFileName')).toBe('文件名')
    expect(materialSourceDetailLabel('pageNumber')).toBe('页码')
    expect(materialSourceDetailLabel('sourceUrl')).toBe('来源网址')
    expect(materialSourceDetailLabel('author')).toBe('作者')
    expect(materialSourceDetailLabel('customField')).toBe('customField')
  })

  it('summarizes content snapshots without repeating the full saved value', () => {
    const details = materialSourceDetails({
      sourceMeta: {
        contentSnapshot: {
          format: 'markdown',
          charCount: 128,
          capturedAt: '2026-07-30T06:00:00.000Z',
          storage: 'material_value',
        },
      },
    })

    expect(details).toEqual([{
      key: 'contentSnapshot',
      value: 'markdown · 128 字符 · 2026-07-30T06:00:00.000Z',
    }])
  })
})
