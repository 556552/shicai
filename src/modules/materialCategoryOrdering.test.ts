import { describe, expect, it } from 'vitest'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import type { MaterialCategory } from './appSupport'
import { materialCategoryReorder } from './materialCategoryOrdering'

const categories = [
  { id: 1, name: '工作', parentId: null, sortOrder: 0 },
  { id: 2, name: '学习', parentId: null, sortOrder: 1 },
  { id: 3, name: '生活', parentId: null, sortOrder: 2 },
  { id: 4, name: '项目', parentId: 1, sortOrder: 0 },
  { id: 5, name: '归档', parentId: 1, sortOrder: 1 },
  { id: 6, name: '子项目', parentId: 4, sortOrder: 0 },
] as MaterialCategory[]

describe('material category ordering', () => {
  it('resolves insertion before, after, and at the end using sibling IDs', () => {
    expect(materialCategoryReorder(categories, 3, 1, 'before')).toEqual({ id: 3, parentId: null, beforeCategoryId: 1 })
    expect(materialCategoryReorder(categories, 3, 1, 'after')).toEqual({ id: 3, parentId: null, beforeCategoryId: 2 })
    expect(materialCategoryReorder(categories, 1, 3, 'after')).toEqual({ id: 1, parentId: null, beforeCategoryId: null })
    expect(materialCategoryReorder(categories, 4, 5, 'after')).toEqual({ id: 4, parentId: 1, beforeCategoryId: null })
  })

  it('ignores unchanged positions, missing nodes, self drops, and cross-parent drops', () => {
    expect(materialCategoryReorder(categories, 1, 2, 'before')).toBeNull()
    expect(materialCategoryReorder(categories, 2, 1, 'after')).toBeNull()
    expect(materialCategoryReorder(categories, 1, 1, 'after')).toBeNull()
    expect(materialCategoryReorder(categories, 1, 99, 'before')).toBeNull()
    expect(materialCategoryReorder(categories, 1, 4, 'before')).toBeNull()
    expect(materialCategoryReorder(categories, 4, 6, 'after')).toBeNull()
  })

  it('keeps pinned siblings first and carries their full subtrees without changing stored order', () => {
    const pinned = new Set([3, 5, 99])
    const index = createMaterialCategoryIndex(categories, pinned)
    expect(index.visibleRows(new Set(categories.map(({ id }) => id))).map(({ category, depth }) => [category.id, depth]))
      .toEqual([[3, 0], [1, 0], [5, 1], [4, 1], [6, 2], [2, 0]])
    expect(index.path(6)).toBe('工作 › 项目 › 子项目')
    expect(index.hasDescendant(1, 6)).toBe(true)
    expect(createMaterialCategoryIndex(categories).visibleRows(new Set([1, 4])).map(({ category }) => category.id))
      .toEqual([1, 4, 6, 5, 2, 3])
    expect(categories.map(({ sortOrder }) => sortOrder)).toEqual([0, 1, 2, 0, 1, 0])
  })

  it('reorders within each pin section and never silently changes pin state', () => {
    const pinned = new Set([1, 3])
    expect(materialCategoryReorder(categories, 1, 3, 'after', pinned))
      .toEqual({ id: 1, parentId: null, beforeCategoryId: null })
    expect(materialCategoryReorder(categories, 3, 1, 'before', pinned))
      .toEqual({ id: 3, parentId: null, beforeCategoryId: 1 })
    expect(materialCategoryReorder(categories, 2, 1, 'before', pinned)).toBeNull()
  })
})