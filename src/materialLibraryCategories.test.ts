import { describe, expect, it } from 'vitest'
import {
  categoryIdForNewGroup,
  createMaterialCategoryIndex,
  materialCategoryPath,
  materialGroupsForCategory,
  toggleMaterialGroupSelection,
  visibleMaterialCategoryRows,
} from './materialLibraryCategories'
import type { MaterialCategory, MaterialGroup } from './modules/appSupport'

function group(id: number, categoryId: number | null): MaterialGroup {
  return { id, categoryId, name: `素材库 ${id}`, displayConfig: {}, createdAt: '', updatedAt: '', itemCount: 0 }
}

describe('material library categories', () => {
  const groups = [group(1, null), group(2, 10), group(3, 20)]

  it('filters all, unclassified, and a concrete category without changing groups', () => {
    expect(materialGroupsForCategory(groups, 'all')).toEqual(groups)
    expect(materialGroupsForCategory(groups, 'unclassified')).toEqual([groups[0]])
    expect(materialGroupsForCategory(groups, 10)).toEqual([groups[1]])
  })

  it('toggles multi-selection without mutating the previous set', () => {
    const selected = new Set([1])
    expect([...toggleMaterialGroupSelection(selected, 2)]).toEqual([1, 2])
    expect([...toggleMaterialGroupSelection(selected, 1)]).toEqual([])
    expect([...selected]).toEqual([1])
  })

  it('creates inside the active concrete category only', () => {
    expect(categoryIdForNewGroup(10)).toBe(10)
    expect(categoryIdForNewGroup('all')).toBeNull()
    expect(categoryIdForNewGroup('unclassified')).toBeNull()
  })

  it('projects arbitrary-depth categories and includes every descendant library', () => {
    const categories = [
      { id: 10, name: '工作', parentId: null, sortOrder: 0 },
      { id: 20, name: '项目', parentId: 10, sortOrder: 0 },
      { id: 30, name: '交付', parentId: 20, sortOrder: 0 },
    ] as MaterialCategory[]
    const nestedGroups = [...groups, group(4, 30)]

    expect(materialGroupsForCategory(nestedGroups, 10, categories).map((entry) => entry.id)).toEqual([2, 3, 4])
    expect(materialGroupsForCategory(nestedGroups, 10, categories, false).map((entry) => entry.id)).toEqual([2])
    expect(materialCategoryPath(categories, 30)).toBe('工作 › 项目 › 交付')
    expect(visibleMaterialCategoryRows(categories, new Set([10, 20])).map((row) => [row.category.id, row.depth])).toEqual([
      [10, 0], [20, 1], [30, 2],
    ])
  })

  it('reuses one category index for paths, rows, and descendant checks', () => {
    const categories = [
      { id: 10, name: '工作', parentId: null, sortOrder: 0 },
      { id: 20, name: '项目', parentId: 10, sortOrder: 0 },
      { id: 30, name: '交付', parentId: 20, sortOrder: 0 },
      { id: 40, name: '归档', parentId: 10, sortOrder: 1 },
    ] as MaterialCategory[]
    const index = createMaterialCategoryIndex(categories)

    expect(index.path(30)).toBe('工作 › 项目 › 交付')
    expect(index.path(30)).toBe('工作 › 项目 › 交付')
    expect([...index.descendantIds(10)]).toEqual([10, 40, 20, 30])
    expect(index.hasDescendant(10, 30)).toBe(true)
    expect(index.hasDescendant(30, 10)).toBe(false)
    expect(index.visibleRows(new Set([10, 20])).map((row) => row.category.id)).toEqual([10, 20, 30, 40])
  })
})
