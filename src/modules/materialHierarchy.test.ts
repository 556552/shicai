import { describe, expect, it } from 'vitest'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import {
  createMaterialHierarchyStage, materialHierarchyAvailable, resolveMaterialHierarchySelection,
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