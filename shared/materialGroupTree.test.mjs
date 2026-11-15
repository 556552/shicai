import assert from 'node:assert/strict'
import test from 'node:test'
import { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, materialContentGroupIds,
  normalizeMaterialGroupMode, projectMaterialGroupHierarchy } from './materialHierarchy.mjs'

const group = (id, patch = {}) => ({ id, contentMode: 'mixed', parentGroupId: null, categoryId: 7,
  itemCount: 0, enabledCount: 0, ...patch })

test('three material modes express independent capabilities and retain legacy defaults', () => {
  for (const [mode, items, children] of [['direct', true, false], ['modules', false, true], ['mixed', true, true], [undefined, true, false], ['unknown', false, false]]) {
    assert.equal(canStoreMaterialItems({ contentMode: mode }), items)
    assert.equal(canContainMaterialGroups({ contentMode: mode }), children)
  }
  assert.equal(normalizeMaterialGroupMode(undefined), 'direct')
  assert.equal(normalizeMaterialGroupMode('unknown'), null)
  assert.equal(canStoreMaterialItems(null), false)
  assert.equal(canStoreMaterialItems({ nodeKind: 'category' }), false)
})

test('containers and mixed libraries coexist at arbitrary depths without changing their own counts', () => {
  const groups = [group(1, { categoryId: null, itemCount: 2, enabledCount: 1 }),
    group(2, { parentGroupId: 1, contentMode: 'modules' }),
    group(3, { parentGroupId: 2, itemCount: 3, enabledCount: 2 }),
    group(4, { parentGroupId: 3, contentMode: 'direct', itemCount: 5, enabledCount: 4 }),
    group(5, { parentGroupId: 2, archived: true, itemCount: 100, enabledCount: 100 })]
  const index = createMaterialGroupIndex(groups)
  assert.deepEqual(index.pathIds(4), [1, 2, 3, 4])
  assert.deepEqual(index.ancestorIds(4), [1, 2, 3])
  assert.equal(index.depthOf(4), 3)
  assert.equal(index.categoryIdOf(4), null)
  assert.equal(index.isUsable(4), true)
  assert.deepEqual(index.childrenOf(2, true).map((row) => row.id), [3])
  assert.deepEqual([...index.descendantIds(2)], [3, 4, 5])
  const projected = projectMaterialGroupHierarchy(groups)
  assert.deepEqual(projected.map((row) => row.itemCount), [2, 0, 3, 5, 100])
  assert.equal(projected[0].aggregateItemCount, 10)
  assert.equal(projected[0].aggregateEnabledCount, 7)
  assert.equal(projected[1].aggregateItemCount, 8)
  assert.equal(projected[2].aggregateItemCount, 8)
  assert.equal(projected[2].categoryId, null)
  assert.equal(groups[2].categoryId, 7)
})

test('content scopes preserve legacy immediate-child expansion and deduplicate overlapping subtrees', () => {
  const groups = [group(1), group(2, { parentGroupId: 1 }), group(3, { parentGroupId: 2, contentMode: 'modules' }),
    group(4, { parentGroupId: 3, contentMode: 'direct' }), group(5, { parentGroupId: 1, archived: true })]
  assert.deepEqual(materialContentGroupIds(groups, [1], { scope: 'self' }), [1])
  assert.deepEqual(materialContentGroupIds(groups, [1], { scope: 'children' }), [1, 2])
  assert.deepEqual(materialContentGroupIds(groups, [1, 2, 3, 4], { scope: 'subtree' }), [1, 2, 4])
  assert.deepEqual(materialContentGroupIds(groups, [1], { scope: 'subtree', includeSelf: false }), [2, 4])
  assert.deepEqual(materialContentGroupIds(groups, [], { scope: 'subtree' }), [])
})

test('every ancestor must remain usable, while archived nodes retain their inspectable path', () => {
  for (const unavailable of [{ archived: true }, { deletedAt: '2026-11-15' }, { contentMode: 'direct' }]) {
    const groups = [group(1), group(2, { parentGroupId: 1, ...unavailable }), group(3, { parentGroupId: 2 }), group(4, { parentGroupId: 3 })]
    const index = createMaterialGroupIndex(groups)
    assert.equal(index.isUsable(4), false)
    assert.deepEqual(index.pathIds(4), [1, 2, 3, 4])
    assert.ok(!materialContentGroupIds(groups, [1], { scope: 'subtree' }).includes(4))
  }
})

test('cycles and orphan nodes are unavailable, bounded to distinct IDs and never selectable as parents', () => {
  const groups = [group(1, { parentGroupId: 2 }), group(2, { parentGroupId: 1 }),
    group(3, { parentGroupId: 404 }), group(4), group(5, { parentGroupId: 4, contentMode: 'unknown' })]
  const index = createMaterialGroupIndex(groups)
  for (const id of [1, 2, 3, 5]) assert.equal(index.isUsable(id), false)
  assert.deepEqual(index.pathIds(1), [])
  assert.deepEqual(index.pathIds(3), [])
  assert.deepEqual([...index.descendantIds(1)], [2])
  assert.equal(index.canAttach(4, 1), false)
  assert.equal(index.canAttach(4, 5), false)
})

test('move targets exclude the source and every descendant but allow moving out to root', () => {
  const index = createMaterialGroupIndex([group(1), group(2, { parentGroupId: 1 }), group(3, { parentGroupId: 2 }),
    group(4, { contentMode: 'direct' }), group(5)])
  assert.equal(index.canAttach(1, 1), false)
  assert.equal(index.canAttach(1, 3), false)
  assert.equal(index.canAttach(2, 4), false)
  assert.equal(index.canAttach(2, 5), true)
  assert.equal(index.canAttach(3, null), true)
})

test('a ten-thousand-level hierarchy computes paths and totals without recursion or a business depth cap', () => {
  const groups = Array.from({ length: 10_000 }, (_, offset) => group(offset + 1, {
    parentGroupId: offset || null, contentMode: offset === 9_999 ? 'mixed' : 'modules',
    itemCount: offset === 9_999 ? 2 : 0, enabledCount: offset === 9_999 ? 1 : 0,
  }))
  const index = createMaterialGroupIndex(groups)
  assert.equal(index.isUsable(10_000), true)
  assert.equal(index.depthOf(10_000), 9_999)
  assert.equal(index.pathIds(10_000).length, 10_000)
  assert.equal(index.descendantIds(1).size, 9_999)
  assert.deepEqual(materialContentGroupIds(groups, [1, 5_000, 10_000], { scope: 'subtree' }), [10_000])
  assert.equal(projectMaterialGroupHierarchy(groups)[0].aggregateEnabledCount, 1)
})