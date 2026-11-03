import { describe, expect, it } from 'vitest'
import { materialGroupReorder, orderMaterialGroups } from './materialGroupOrdering'

const groups = [
  { id: 1, categoryId: 10 }, { id: 2, categoryId: 10 }, { id: 3, categoryId: 20 },
  { id: 4, categoryId: 10 }, { id: 5, categoryId: null }, { id: 6, categoryId: null },
]
const ids = (entries: Array<{ id: number }>) => entries.map((entry) => entry.id)

describe('material group ordering', () => {
  it('uses pinned order, then manual order, then the existing order for new libraries', () => {
    expect(ids(orderMaterialGroups(groups, [4, 2], [6, 4, 3, 99, 6]))).toEqual([4, 2, 6, 3, 1, 5])
    expect(ids(orderMaterialGroups(groups, [], []))).toEqual([1, 2, 3, 4, 5, 6])
    expect(ids(groups)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('moves ordinary libraries in the same category and preserves hidden libraries', () => {
    const patch = materialGroupReorder(groups, 4, 1, 'before', [], [99])
    expect(patch).toEqual({ materialGroupOrderIds: [4, 1, 2, 3, 5, 6] })
    expect(materialGroupReorder(groups, 1, 4, 'after', [], [])).toEqual({ materialGroupOrderIds: [2, 3, 4, 1, 5, 6] })
    expect(materialGroupReorder(groups, 6, 5, 'before', [], [])).toEqual({ materialGroupOrderIds: [1, 2, 3, 4, 6, 5] })
  })

  it('rejects cross-category, cross-pin, missing and unchanged card moves', () => {
    expect(materialGroupReorder(groups, 1, 3, 'before', [], [])).toBeNull()
    expect(materialGroupReorder(groups, 1, 2, 'before', [1], [])).toBeNull()
    expect(materialGroupReorder(groups, 99, 2, 'before', [], [])).toBeNull()
    expect(materialGroupReorder(groups, 1, 1, 'before', [], [])).toBeNull()
    expect(materialGroupReorder(groups, 1, 2, 'before', [], [])).toBeNull()
  })

  it('shares pinned order between cards and cross-category shortcut reordering', () => {
    expect(materialGroupReorder(groups, 1, 2, 'before', [2, 3, 1], [])).toEqual({ pinnedMaterialGroupIds: [1, 2, 3] })
    expect(materialGroupReorder(groups, 1, 3, 'before', [2, 3, 1], [])).toBeNull()
    expect(materialGroupReorder(groups, 1, 3, 'before', [2, 3, 1], [], true)).toEqual({ pinnedMaterialGroupIds: [2, 1, 3] })
    expect(materialGroupReorder(groups, 4, 1, 'before', [], [], true)).toBeNull()
  })
})