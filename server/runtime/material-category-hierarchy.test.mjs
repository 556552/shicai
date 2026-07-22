import assert from 'node:assert/strict'
import test from 'node:test'
import { projectMaterialCategoryHierarchy } from './app-data.mjs'

test('material category hierarchy keeps preorder depth and recursive totals', () => {
  const categories = projectMaterialCategoryHierarchy([
    { id: 1, name: '根', parentId: null, sortOrder: 0, directGroupCount: 1, directItemCount: 2 },
    { id: 2, name: '子', parentId: 1, sortOrder: 0, directGroupCount: 2, directItemCount: 3 },
    { id: 3, name: '孙', parentId: 2, sortOrder: 0, directGroupCount: 4, directItemCount: 5 },
    { id: 4, name: '根二', parentId: null, sortOrder: 1, directGroupCount: 1, directItemCount: 1 },
  ])

  assert.deepEqual(categories.map(({ id, parentId, depth }) => ({ id, parentId, depth })), [
    { id: 1, parentId: null, depth: 0 },
    { id: 2, parentId: 1, depth: 1 },
    { id: 3, parentId: 2, depth: 2 },
    { id: 4, parentId: null, depth: 0 },
  ])
  assert.deepEqual(
    categories.map(({ id, groupCount, itemCount, childCount }) => ({ id, groupCount, itemCount, childCount })),
    [
      { id: 1, groupCount: 7, itemCount: 10, childCount: 1 },
      { id: 2, groupCount: 6, itemCount: 8, childCount: 1 },
      { id: 3, groupCount: 4, itemCount: 5, childCount: 0 },
      { id: 4, groupCount: 1, itemCount: 1, childCount: 0 },
    ],
  )
})

test('material category hierarchy degrades invalid cycles to an editable root', () => {
  const categories = projectMaterialCategoryHierarchy([
    { id: 1, name: '甲', parentId: 2, sortOrder: 0, directGroupCount: 0, directItemCount: 0 },
    { id: 2, name: '乙', parentId: 1, sortOrder: 0, directGroupCount: 0, directItemCount: 0 },
  ])
  assert.equal(categories.length, 2)
  assert.equal(categories[0].parentId, null)
  assert.equal(categories[1].parentId, categories[0].id)
})
