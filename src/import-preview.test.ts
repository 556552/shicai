import { describe, expect, it } from 'vitest'
import {
  buildImportPreviewRows,
  importAcceptedCount,
  mergeTaggedText,
  type ImportPreviewState,
} from './importPreview'

describe('import preview helpers', () => {
  it('matches existing rows by text identity while allowing new tags', () => {
    const rows = buildImportPreviewRows(
      ['甲 #新标签', '乙', '乙 #重复'],
      [{ id: 7, value: '甲' }],
    )

    expect(rows.map((row) => row.status)).toEqual(['existing', 'new', 'duplicate'])
    expect(rows[0].existingId).toBe(7)
  })

  it('parses tab metadata for tags, weight and enabled state', () => {
    const rows = buildImportPreviewRows(['甲\t#新\tweight=2.5\tenabled=false'], [
      { id: 7, value: '甲' },
    ])

    expect(rows[0]).toMatchObject({
      value: '甲 #新',
      status: 'existing',
      existingId: 7,
      weight: 2.5,
      enabled: false,
    })
  })

  it('merges only missing tags into current text', () => {
    expect(mergeTaggedText('甲 #旧', '甲 #旧 #新')).toBe('甲 #旧 #新')
    expect(mergeTaggedText('甲 #旧', '甲 #旧')).toBe('甲 #旧')
  })

  it('counts accepted rows by conflict strategy', () => {
    const rows = buildImportPreviewRows(['甲 #新', '乙', '乙'], [{ id: 1, value: '甲' }])
    const preview = (strategy: ImportPreviewState['strategy']): ImportPreviewState => ({
      target: 'materials',
      fileName: 'items.txt',
      rows,
      strategy,
    })

    expect(importAcceptedCount(preview('skip'))).toBe(1)
    expect(importAcceptedCount(preview('keep'))).toBe(3)
    expect(importAcceptedCount(preview('merge'))).toBe(2)
    expect(importAcceptedCount(preview('replace'))).toBe(2)
  })

  it('keeps unsafe runtime import preview inputs from crashing helpers', () => {
    const throwingValue = {
      toString() {
        throw new Error('bad preview text')
      },
    }
    const rows = buildImportPreviewRows([
      throwingValue,
      '甲\t#新\tweight=2\tenabled=true',
      '甲 #重复',
    ] as never, [null, { id: 1, value: throwingValue }] as never)

    expect(rows.map((row) => row.status)).toEqual(['new', 'duplicate'])
    expect(rows[0]).toMatchObject({ value: '甲 #新', weight: 2, enabled: true })
    expect(mergeTaggedText(throwingValue as never, '甲 #新')).toBe('#新')
    expect(importAcceptedCount(null as never)).toBe(0)
  })
})
