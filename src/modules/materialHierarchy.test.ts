import { describe, expect, it } from 'vitest'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import {
  createMaterialHierarchyPathValidator, createMaterialHierarchyStage, materialHierarchyAvailable, resolveMaterialHierarchySelection,
  materialHierarchyLibraries, materialHierarchyModules, materialHierarchyTrace, toggleMaterialHierarchyCandidate,
} from './materialHierarchy'
import type { MaterialNodeDrawResult } from './materialHierarchyTypes'

const group = (id: number, patch: Partial<MaterialGroup> = {}): MaterialGroup => ({
  id, name: `库${id}`, categoryId: 1, parentGroupId: null, contentMode: 'direct',
  itemCount: 2, enabledCount: 2, displayConfig: {}, createdAt: '', updatedAt: '', ...patch,
})
const categories = [{ id: 1, name: '根', parentId: null }, { id: 2, name: '子', parentId: 1 }, { id: 3, name: '其他', parentId: null }] as MaterialCategory[]
const ids = (rows: MaterialGroup[]) => rows.map((row) => row.id)

describe('material hierarchy candidate scopes', () => {
  it('separates ordinary roots, module containers and module leaves across a category subtree', () => {
    const groups = [group(1), group(2, { categoryId: 2, contentMode: 'modules' }), group(3, { categoryId: 2, parentGroupId: 2 }), group(4, { categoryId: 3 }), group(5, { categoryId: null }), group(6, { archived: true })]
    expect(ids(materialHierarchyLibraries(groups, categories, 1, true, 'all'))).toEqual([1, 2])
    expect(ids(materialHierarchyLibraries(groups, categories, 1, false, 'all'))).toEqual([1])
    expect(ids(materialHierarchyLibraries(groups, categories, 1, true, 'direct'))).toEqual([1])
    expect(ids(materialHierarchyLibraries(groups, categories, 1, true, 'modules'))).toEqual([2])
    expect(ids(materialHierarchyLibraries(groups, categories, null, true, 'all'))).toEqual([5])
    expect(ids(materialHierarchyModules(groups, 2))).toEqual([3])
  })

  it('treats a container with no direct items but usable descendant modules as available', () => {
    const parent = group(1, { contentMode: 'modules', itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 1, aggregateEnabledCount: 10 })
    expect(materialHierarchyAvailable(parent)).toBe(true)
    expect(materialHierarchyAvailable({ ...parent, availableModuleCount: 0, aggregateEnabledCount: 0 })).toBe(false)
    expect(materialHierarchyAvailable(group(2, { enabledCount: 0 }))).toBe(false)
  })

  it('retains explicit invalid IDs for confirmation instead of silently narrowing the pool', () => {
    const groups = [group(1), group(2), group(3, { enabledCount: 0 })]
    const all = createMaterialHierarchyStage()
    expect(ids(resolveMaterialHierarchySelection(groups, all.selectedIds).nodes)).toEqual([1, 2])
    const selected = toggleMaterialHierarchyCandidate(all, groups, 1)
    expect(selected.selectedIds).toEqual([2])
    expect(resolveMaterialHierarchySelection(groups, []).nodes).toEqual([])
    const stale = resolveMaterialHierarchySelection([group(1), group(2, { enabledCount: 0 })], [1, 2, 2, 99])
    expect(ids(stale.nodes)).toEqual([1])
    expect(stale.unavailableIds).toEqual([2, 99])
    expect(resolveMaterialHierarchySelection([group(1)], [2]).unavailableIds).toEqual([2])
  })

  it('includes candidates beyond the displayed page when selecting from the full catalog', () => {
    const groups = Array.from({ length: 150 }, (_, index) => group(index + 1))
    const selected = toggleMaterialHierarchyCandidate(createMaterialHierarchyStage(), groups, 1)
    const resolved = resolveMaterialHierarchySelection(groups, selected.selectedIds)
    expect(resolved.nodes).toHaveLength(149)
    expect(ids(resolved.nodes)).toContain(150)
    expect(resolved.unavailableIds).toEqual([])
  })

  it('records manual paths separately from random draw evidence without mixing entity identities', () => {
    expect(materialHierarchyTrace(1, 10, undefined, 11)).toEqual({ categoryId: 1, libraryId: 10, moduleId: 11, librarySelection: 'manual', moduleSelection: 'manual' })
    const stage = { ...createMaterialHierarchyStage(), result: { nodes: [group(10), group(20)], meta: { seed: 'library-seed', poolHash: 'pool-1' } } as MaterialNodeDrawResult }
    const moduleStage = { ...createMaterialHierarchyStage(), result: { nodes: [group(11)], meta: { seed: 'module-seed', poolHash: 'pool-2' } } as MaterialNodeDrawResult }
    expect(materialHierarchyTrace(1, 10, stage, 11, moduleStage)).toMatchObject({
      libraryId: 10, moduleId: 11, librarySelection: 'random', moduleSelection: 'random',
      librarySeed: 'library-seed', moduleSeed: 'module-seed', libraryPoolHash: 'pool-1', modulePoolHash: 'pool-2', libraryDrawnIds: [10, 20], moduleDrawnIds: [11],
    })
  })
})

describe('material hierarchy path validity against the current catalog', () => {
  const groups = [group(1, { categoryId: 2 }), group(10, { categoryId: 2, contentMode: 'modules' }), group(11, { categoryId: 2, parentGroupId: 10 }), group(20, { categoryId: null }), group(30, { categoryId: null, contentMode: 'modules' }), group(31, { categoryId: null, parentGroupId: 30 })]
  const trace = { categoryId: 2, libraryId: 10, moduleId: 11, libraryCategoryId: 1, libraryIncludeDescendants: true }

  it('accepts direct entries and category descendants while binding the actual target group', () => {
    const valid = createMaterialHierarchyPathValidator(groups, categories)
    expect(valid()).toBe(true)
    expect(valid(undefined, 999)).toBe(true)
    expect(valid({ categoryId: 2, libraryId: 1 }, 1)).toBe(true)
    expect(valid({ categoryId: 2, libraryId: 10 }, 10)).toBe(true)
    expect(valid({ ...trace, categoryId: 1 }, 11)).toBe(true)
    expect(valid(trace)).toBe(true)
    expect(valid(trace, 1)).toBe(false)
    expect(valid({ categoryId: 2, libraryId: 1 }, 10)).toBe(false)
    expect(valid({ ...trace, categoryId: 99 }, 11)).toBe(false)
    expect(valid({ ...trace, libraryCategoryId: 99 }, 11)).toBe(false)
  })

  it('rejects an old ordinary root path after migration into a parent in the same category', () => {
    const direct = { categoryId: 2, libraryId: 1 }
    expect(createMaterialHierarchyPathValidator(groups, categories)(direct, 1)).toBe(true)
    const moved = groups.map((entry) => entry.id === 1 ? { ...entry, parentGroupId: 10 } : entry)
    const valid = createMaterialHierarchyPathValidator(moved, categories)
    expect(valid(direct, 1)).toBe(false)
    expect(valid({ categoryId: 2, libraryId: 10, moduleId: 1 }, 1)).toBe(true)
  })

  it('rejects archived parents and modules moved out of their original parent', () => {
    expect(createMaterialHierarchyPathValidator(groups, categories)(trace, 11)).toBe(true)
    const archived = groups.map((entry) => entry.id === 10 ? { ...entry, archived: true } : entry)
    expect(createMaterialHierarchyPathValidator(archived, categories)(trace, 11)).toBe(false)
    const moved = groups.map((entry) => entry.id === 11 ? { ...entry, parentGroupId: null } : entry)
    expect(createMaterialHierarchyPathValidator(moved, categories)(trace, 11)).toBe(false)
    expect(createMaterialHierarchyPathValidator(groups.filter((entry) => entry.id !== 10), categories)(trace, 11)).toBe(false)
  })

  it('checks the original draw category when ancestry changes without changing group categories', () => {
    const valid = createMaterialHierarchyPathValidator(groups, categories)
    expect(valid(trace, 11)).toBe(true)
    expect(valid({ ...trace, libraryIncludeDescendants: false }, 11)).toBe(false)
    expect(valid({ ...trace, libraryCategoryId: 2, libraryIncludeDescendants: false }, 11)).toBe(true)
    const reparented = categories.map((category) => category.id === 2 ? { ...category, parentId: 3 } : category)
    expect(createMaterialHierarchyPathValidator(groups, reparented)(trace, 11)).toBe(false)
    expect(createMaterialHierarchyPathValidator(groups, reparented)({ categoryId: 2, libraryId: 10, moduleId: 11 }, 11)).toBe(true)
  })

  it('keeps unclassified roots and modules separate from classified trees', () => {
    const valid = createMaterialHierarchyPathValidator(groups, categories)
    expect(valid({ categoryId: null, libraryId: 20 }, 20)).toBe(true)
    expect(valid({ categoryId: null, libraryId: 30, moduleId: 31, libraryCategoryId: null }, 31)).toBe(true)
    expect(valid({ categoryId: 1, libraryId: 20 }, 20)).toBe(false)
    expect(valid({ categoryId: null, libraryId: 1 }, 1)).toBe(false)
    expect(valid({ ...trace, libraryCategoryId: null }, 11)).toBe(false)
  })
})