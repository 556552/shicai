import { expect, it } from 'vitest'
import type { AppData, GenerationHistory } from './appSupport'
import { normalizeGenerationSourceScope, type GenerationSourceScope } from './generationSource'
import { resolveHistoryRuleRestore } from './historyRuleRestore'

const data = { groups: [{ id: 1, name: '当前库', categoryId: 1 }, { id: 2, name: '归档库', archived: true, categoryId: 1 }], categories: [{ id: 1, name: '工作' }] } as AppData
const history = (sourceScope?: GenerationSourceScope, groupId: number | null = 99) => ({ groupId, countRequested: 100,
  allowRepeat: true, includeIndex: false, outputFormat: 'lines',
  ...(sourceScope ? { ruleSnapshot: { groupId, sourceScope } } : {}),
}) as GenerationHistory

it.each([
  { kind: 'group', groupId: 99, categoryId: null },
  { kind: 'group', groupId: 2, categoryId: 1 },
  { kind: 'category', categoryId: 99 },
  { kind: 'custom', groupIds: [1, 99] },
  { kind: 'custom', groupIds: [1, 2] },
  { kind: 'custom', groupIds: [] },
  { kind: 'smartView', smartViewId: 0 },
  { kind: 'group', groupId: 1, categoryId: 1, selectionPath: { categoryId: 1, libraryId: 99 } },
] as GenerationSourceScope[])('rejects a missing source without falling back or shrinking: %o', (source) => {
  expect(resolveHistoryRuleRestore(history(source), data)).toBeNull()
})

it('rejects legacy history whose original library has been deleted or is unknown', () => {
  expect(resolveHistoryRuleRestore(history(), data)).toBeNull()
  expect(resolveHistoryRuleRestore(history(undefined, null), data)).toBeNull()
})

it('restores valid saved scopes and retains legacy count/repeat values', () => {
  for (const scope of [{ kind: 'group', groupId: 1, categoryId: 1 }, { kind: 'category', categoryId: 1 }, { kind: 'custom', groupIds: [1] }] as GenerationSourceScope[]) {
    expect(resolveHistoryRuleRestore(history(scope), data)?.sourceScope).toEqual(scope)
  }
  expect(resolveHistoryRuleRestore(history(undefined, 1), data)?.defaults.defaultAllowRepeat).toBe(true)
  expect(normalizeGenerationSourceScope(null, data.groups, data.categories, 1)).toEqual({ kind: 'group', groupId: 1, categoryId: 1 })
})

it.each([
  { kind: 'custom', groupIds: '1' },
  { kind: 'group', groupId: 1, categoryId: 1, selectionPath: { libraryId: 1, libraryCandidateIds: '1' } },
])('rejects malformed saved sources without throwing or changing to the current library: %o', (source) => {
  expect(resolveHistoryRuleRestore(history(source as unknown as GenerationSourceScope), data)).toBeNull()
})

it('uses the actual saved scope when legacy history metadata refers to another library', () => {
  expect(resolveHistoryRuleRestore(history({ kind: 'group', groupId: 1, categoryId: 1 }), data)?.groupId).toBe(1)
})