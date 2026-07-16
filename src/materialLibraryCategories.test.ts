import { describe, expect, it } from 'vitest'
import {
  categoryIdForNewGroup,
  materialGroupsForCategory,
  toggleMaterialGroupSelection,
} from './materialLibraryCategories'
import type { MaterialGroup } from './modules/appSupport'

function group(id: number, categoryId: number | null): MaterialGroup {
  return { id, categoryId, name: `素材库 ${id}`, displayConfig: {} as never, createdAt: '', updatedAt: '', itemCount: 0 }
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
})
