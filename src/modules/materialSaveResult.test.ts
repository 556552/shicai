import { describe, expect, it } from 'vitest'
import { resolveInsertedMaterialSave, uniqueLinesForSave } from './materialSaveResult'

describe('materialSaveResult', () => {
  it('uses server inserted ids even when the current page omits old items', () => {
    const save = resolveInsertedMaterialSave(4, ['晚霞'], {
      insertedIds: [19],
      insertedValues: ['晚霞'],
      data: {
        items: [
          { id: 11, groupId: 4, value: '春风' },
          { id: 12, groupId: 4, value: '秋月' },
          { id: 19, groupId: 4, value: '晚霞' },
        ] as never,
      },
    })
    expect(save).toEqual({ groupId: 4, itemIds: [19], values: ['晚霞'] })
  })

  it('does not invent ids from the current filtered page', () => {
    expect(resolveInsertedMaterialSave(4, ['晚霞'], {
      data: { items: [{ id: 11, groupId: 4, value: '春风' }] as never },
    })).toBeNull()
  })

  it('skips local inventory when the loaded page is incomplete', () => {
    const filteredPage = uniqueLinesForSave(['晚霞', '春风'], null)
    expect(filteredPage.valuesToSave).toEqual(['晚霞', '春风'])
    const complete = uniqueLinesForSave(['晚霞', '春风'], new Set(['春风']))
    expect(complete).toEqual({ valuesToSave: ['晚霞'], duplicateValues: ['春风'] })
  })

  it('preserves repeated input and existing values when deduplication is disabled', () => {
    const lines = ['一', '一', '二']
    const result = uniqueLinesForSave(lines, new Set(['一']), false)
    expect(result).toEqual({ valuesToSave: lines, duplicateValues: [] })
    expect(result.valuesToSave).not.toBe(lines)
    expect(uniqueLinesForSave(lines, new Set(['一']), true)).toEqual({ valuesToSave: ['二'], duplicateValues: ['一'] })
  })
})
