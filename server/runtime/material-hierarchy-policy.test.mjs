import assert from 'node:assert/strict'
import test from 'node:test'
import { isMaterialGroupUsable, materialHierarchyAvailable, materialHierarchyLibraries, materialHierarchyModules, projectMaterialGroupHierarchy, resolveMaterialHierarchySelection } from '../../shared/materialHierarchy.mjs'

const group = (id, patch = {}) => ({ id, categoryId: 1, parentGroupId: null, itemCount: 1, enabledCount: 1, ...patch })
const ids = (groups) => groups.map((entry) => entry.id)

test('shared hierarchy distinguishes root libraries, empty editable modules and unavailable parent chains', () => {
  const groups = [group(1), group(2, { contentMode: 'modules' }), group(3, { parentGroupId: 2 }),
    group(4, { parentGroupId: 2, itemCount: 0, enabledCount: 0 }), group(5, { parentGroupId: 1 }),
    group(6, { contentMode: 'modules', archived: true }), group(7, { parentGroupId: 6 }),
    group(8, { categoryId: null }), group(9, { parentGroupId: 999 }), group(10, { deletedAt: '2026-11-04' })]
  const byId = new Map(groups.map((entry) => [entry.id, entry]))
  assert.equal(isMaterialGroupUsable(groups[0]), true, 'legacy ordinary libraries do not require a mode field')
  assert.equal(isMaterialGroupUsable(groups[8]), true, 'without a catalog only local status can be checked')
  assert.equal(isMaterialGroupUsable(groups[8], byId), false)
  assert.deepEqual(ids(materialHierarchyLibraries(groups, new Set([1]), 'all')), [1, 2])
  assert.deepEqual(ids(materialHierarchyLibraries(groups, null, 'all')), [8])
  assert.deepEqual(ids(materialHierarchyModules(groups, 2)), [3, 4], 'empty modules remain manageable')
  assert.equal(materialHierarchyAvailable(groups[3]), false)
  assert.deepEqual(materialHierarchyModules(groups, 1), [], 'ordinary roots cannot own modules')
  assert.deepEqual(materialHierarchyModules(groups, 6), [], 'archived parents hide their children')
  assert.deepEqual(materialHierarchyModules(groups, 999), [])
})

test('shared explicit node selection preserves candidate order and reports lost IDs without widening an empty pool', () => {
  const candidates = [group(3), group(1), group(2, { enabledCount: 0 })]
  assert.deepEqual(ids(resolveMaterialHierarchySelection(candidates).nodes), [3, 1])
  assert.deepEqual(ids(resolveMaterialHierarchySelection(candidates, null).nodes), [3, 1])
  assert.deepEqual(resolveMaterialHierarchySelection(candidates, []), { nodes: [], unavailableIds: [] })
  const selected = [1, 3, 2, 99, 99]
  const resolved = resolveMaterialHierarchySelection(candidates, selected)
  assert.deepEqual(ids(resolved.nodes), [3, 1])
  assert.deepEqual(resolved.unavailableIds, [2, 99])
  assert.deepEqual(selected, [1, 3, 2, 99, 99])
  assert.deepEqual(resolveMaterialHierarchySelection([group(1)], [1, 3]).unavailableIds, [3])
})

test('shared projection aggregates usable modules once and preserves root direct counts and inherited null categories', () => {
  const groups = [group(1), group(2, { contentMode: 'modules', categoryId: null, itemCount: 0, enabledCount: 0 }),
    group(3, { parentGroupId: 2, categoryId: 99, itemCount: 4, enabledCount: 2 }),
    group(4, { parentGroupId: 2, itemCount: 7, enabledCount: 0 }),
    group(5, { parentGroupId: 2, archived: true, itemCount: 100 })]
  const projected = projectMaterialGroupHierarchy(groups)
  assert.equal(projected[0].aggregateItemCount, 1)
  assert.equal(projected[1].itemCount, 0)
  assert.equal(projected[1].moduleCount, 2)
  assert.equal(projected[1].availableModuleCount, 1)
  assert.equal(projected[1].aggregateItemCount, 11)
  assert.equal(projected[1].aggregateEnabledCount, 2)
  assert.equal(projected[2].categoryId, null)
  assert.equal(groups[2].categoryId, 99, 'projection does not change stored DTO input')
})