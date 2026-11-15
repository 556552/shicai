import assert from 'node:assert/strict'
import test from 'node:test'
import { backupGenerationSourceScope, restoreGenerationSourceScope } from './generation-source-backup.mjs'

test('smart view generation sources use stable backup keys', () => {
  const backedUp = backupGenerationSourceScope(
    { kind: 'smartView', smartViewId: 12 },
    new Map(),
    new Map(),
    new Map([[12, 'smart-view-12']]),
  )
  assert.deepEqual(backedUp, { kind: 'smartView', smartViewBackupId: 'smart-view-12' })
  assert.deepEqual(
    restoreGenerationSourceScope(backedUp, new Map(), new Map(), new Map([['smart-view-12', 42]])),
    { kind: 'smartView', smartViewId: 42 },
  )
})

test('missing smart view mappings preserve an explicit empty source', () => {
  assert.deepEqual(
    backupGenerationSourceScope({ kind: 'smartView', smartViewId: 99 }, new Map(), new Map(), new Map()),
    { kind: 'custom', groupBackupIds: [], itemSelection: { mode: 'selected', itemBackupIds: [] } },
  )
  assert.deepEqual(
    restoreGenerationSourceScope({ kind: 'smartView', smartViewBackupId: 'missing' }, new Map(), new Map(), new Map()),
    { kind: 'custom', groupIds: [], itemSelection: { mode: 'selected', itemIds: [] } },
  )
})


const categories = new Map([[1, 'category-1']])
const groups = new Map([[10, 'group-10'], [11, 'group-11']])
const items = new Map([[100, 'item-100'], [101, 'item-101']])
const restoredCategories = new Map([['category-1', 201]])
const restoredGroups = new Map([['group-10', 210], ['group-11', 211]])
const restoredItems = new Map([['item-100', 300], ['item-101', 301]])
const backup = (scope, itemMap = items) => backupGenerationSourceScope(scope, categories, groups, new Map(), itemMap)
const restore = (scope, itemMap = restoredItems) => restoreGenerationSourceScope(scope, restoredCategories, restoredGroups, new Map(), itemMap)
const scope = { kind: 'group', categoryId: 1, groupId: 11, itemSelection: { mode: 'selected', itemIds: [100, 101] } }
const assertClosed = (source, backingUp = false) => {
  assert.ok(source, 'unavailable sources must not become the default-source null value')
  assert.deepEqual(source.itemSelection, { mode: 'selected', [backingUp ? 'itemBackupIds' : 'itemIds']: [] })
}

test('a partially or fully missing selected material pool fails closed in both mapping directions', () => {
  for (const itemMap of [new Map([[100, 'item-100']]), new Map()]) {
    const backedUp = backup(scope, itemMap)
    assertClosed(backedUp, true)
    assertClosed(restore(backedUp))
  }
  const complete = backup(scope)
  for (const itemMap of [new Map([['item-100', 300]]), new Map()]) assertClosed(restore(complete, itemMap))
})

test('missing category, group, smart-view and custom-group source references never become unrestricted', () => {
  for (const original of [
    { kind: 'category', categoryId: 999 },
    { kind: 'group', categoryId: null, groupId: 999 },
    { kind: 'group', categoryId: 999, groupId: 11 },
    { kind: 'custom', groupIds: [10, 999] },
    { kind: 'custom', groupIds: [999] },
    { kind: 'smartView', smartViewId: 999 },
  ]) assertClosed(backup(original), true)
  for (const original of [
    { kind: 'category', categoryBackupId: 'missing' },
    { kind: 'group', categoryBackupId: null, groupBackupId: 'missing' },
    { kind: 'custom', groupBackupIds: ['group-10', 'missing'] },
    { kind: 'custom', groupBackupIds: ['missing'] },
  ]) assertClosed(restore(original))
})

test('every missing path ancestor and candidate reference blocks the entire otherwise available source', () => {
  const path = { categoryId: 1, libraryCategoryId: 1, libraryId: 10, moduleId: 11,
    libraryCandidateIds: [10], moduleCandidateIds: [11], libraryDrawnIds: [10, 10], moduleDrawnIds: [11] }
  for (const field of ['categoryId', 'libraryCategoryId', 'libraryId', 'moduleId',
    'libraryCandidateIds', 'moduleCandidateIds', 'libraryDrawnIds', 'moduleDrawnIds']) {
    const original = { ...scope, itemSelection: { mode: 'all' }, selectionPath: { ...path, [field]: Array.isArray(path[field]) ? [999] : 999 } }
    const mapped = backup(original)
    assertClosed(mapped, true)
    assertClosed(restore(mapped))
  }
  const complete = backup({ ...scope, selectionPath: path })
  for (const field of ['categoryBackupId', 'libraryCategoryBackupId', 'libraryBackupId', 'moduleBackupId',
    'libraryCandidateBackupIds', 'moduleCandidateBackupIds', 'libraryDrawnBackupIds', 'moduleDrawnBackupIds']) {
    const broken = { ...complete, selectionPath: { ...complete.selectionPath,
      [field]: field.endsWith('Ids') ? ['group-11', 'missing'] : 'missing' } }
    assertClosed(restore(broken))
  }
  const missingParent = { ...complete, selectionPath: { ...complete.selectionPath, libraryBackupId: 'missing' } }
  assertClosed(restore(missingParent))
  const missingCandidates = { ...complete, selectionPath: { ...complete.selectionPath, moduleCandidateBackupIds: ['group-11', 'missing'] } }
  assertClosed(restore(missingCandidates))
})

test('complete sources retain ordered evidence, explicit-empty semantics, and nullable unclassified categories', () => {
  const original = { ...scope, includeModules: true, includeDescendants: false, selectionPath: {
    categoryId: 1, libraryCategoryId: null, libraryId: 10, moduleId: 11, librarySeed: 'seed',
    libraryDrawnIds: [10, 10], moduleCandidateIds: [11, 11], moduleDrawnIds: [11, 11],
  } }
  assert.deepEqual(restore(backup(original)), { ...original, categoryId: 201, groupId: 211,
    itemSelection: { mode: 'selected', itemIds: [300, 301] }, selectionPath: {
      ...original.selectionPath, categoryId: 201, libraryId: 210, moduleId: 211,
      libraryDrawnIds: [210, 210], moduleCandidateIds: [211], moduleDrawnIds: [211, 211],
    } })
  assert.deepEqual(restore(backup({ ...scope, itemSelection: { mode: 'selected', itemIds: [] } })).itemSelection,
    { mode: 'selected', itemIds: [] })
  assert.equal(backup(null), null)
  assert.equal(restore(null), null)
})


test('V2 deep paths map every ancestor and ordered random evidence without losing scope', () => {
  const original = { kind: 'group', categoryId: null, groupId: 11, version: 2, contentScope: 'subtree', selectionPath: {
    version: 2, categoryId: null, libraryId: 10, moduleId: 11,
    steps: [{ groupId: 10, parentGroupId: null, selection: 'random', candidateIds: [10], drawnIds: [10, 10], seed: 'root' },
      { groupId: 11, parentGroupId: 10, selection: 'manual' }],
  } }
  const encoded = backup(original)
  assert.equal(encoded.selectionPath.steps[1].parentGroupBackupId, 'group-10')
  assert.equal('groupId' in encoded.selectionPath.steps[0], false)
  const restored = restore(encoded)
  assert.equal(restored.version, 2)
  assert.equal(restored.contentScope, 'subtree')
  assert.deepEqual(restored.selectionPath.steps, [{ groupId: 210, parentGroupId: null, selection: 'random', candidateIds: [210], drawnIds: [210, 210], seed: 'root' }, { groupId: 211, parentGroupId: 210, selection: 'manual' }])
  assertClosed(restore({ ...encoded, selectionPath: { ...encoded.selectionPath, steps: [{ ...encoded.selectionPath.steps[0], candidateBackupIds: ['missing'] }] } }))
})