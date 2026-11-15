import { describe, expect, it } from 'vitest'
import { materialGroupHierarchyRows, materialGroupReorder, orderMaterialGroups } from './materialGroupOrdering'

const groups = [
  { id: 1, categoryId: 10 }, { id: 2, categoryId: 10 }, { id: 3, categoryId: 20 },
  { id: 4, categoryId: 10 }, { id: 5, categoryId: null }, { id: 6, categoryId: null },
]
const ids = (entries: Array<{ id: number }>) => entries.map((entry) => entry.id)

describe('material group ordering', () => {
  it('keeps arbitrary-depth subtrees together while filtered parents do not hide matching children', () => {
    const rows = [{ id: 4, parentGroupId: 3 }, { id: 1 }, { id: 2, parentGroupId: 1 }, { id: 3, parentGroupId: 2 }, { id: 5 }]
    expect(materialGroupHierarchyRows(rows).map(({ group, nested }) => [group.id, nested])).toEqual([[1, false], [2, true], [3, true], [4, true], [5, false]])
    expect(materialGroupHierarchyRows(rows.filter((group) => group.id !== 2)).map(({ group }) => group.id)).toEqual([1, 3, 4, 5])
  })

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

  it('sorts modules only within their parent library while preserving the rest of the saved order', () => {
    const libraries = [
      ...groups,
      { id: 7, categoryId: 10, parentGroupId: 1 },
      { id: 8, categoryId: 10, parentGroupId: 2 },
      { id: 9, categoryId: 10, parentGroupId: 1 },
    ]
    const order = [1, 7, 8, 9, 2, 3, 4, 5, 6]
    expect(materialGroupReorder(libraries, 9, 7, 'before', [], order)).toEqual({ materialGroupOrderIds: [1, 9, 7, 8, 2, 3, 4, 5, 6] })
    expect(materialGroupReorder(libraries, 9, 8, 'before', [], order)).toBeNull()
    expect(materialGroupReorder(libraries, 9, 1, 'before', [], order)).toBeNull()
    expect(materialGroupReorder(libraries, 9, 7, 'before', [7, 8, 9], order)).toEqual({ pinnedMaterialGroupIds: [9, 7, 8] })
    expect(materialGroupReorder(libraries, 9, 8, 'before', [7, 8, 9], order)).toBeNull()
    expect(materialGroupReorder(libraries, 9, 8, 'before', [7, 8, 9], order, true)).toEqual({ pinnedMaterialGroupIds: [7, 9, 8] })
  })
})