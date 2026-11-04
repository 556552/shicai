import { describe, expect, it } from 'vitest'
import { generateRandomSelection as client } from './randomEngine'
import { generateRandomSelection as server } from '../server/random-engine.mjs'
import { generationSourceGroupIds, normalizeGenerationSourceScope, resolveGenerationSourceScopeOnApply } from './modules/generationSource'

const candidates = [1, 2, 3].map((id) => ({ id, groupId: 1, value: `素材 ${id}`, item: { id }, tags: ['测试'] }))

describe('explicit material selections', () => {
  it('keeps both engines inside the selected pool and preserves seeded parity', () => {
    const rule = { count: 10, allowRepeat: true, seed: 'selected-items', filters: { itemIds: [2, 3] } }
    expect(client(rule, candidates).itemIds).toEqual(server(rule, candidates).itemIds)
    expect(new Set(client(rule, candidates).itemIds)).toEqual(new Set([2, 3]))
    expect(client(rule, candidates).meta.filters?.itemIds).toEqual([2, 3])
  })

  it('rejects an explicitly empty selection instead of drawing the full pool', () => {
    for (const generate of [client, server]) {
      expect(() => generate({ count: 1, allowRepeat: false, filters: { itemIds: [] } }, candidates)).toThrow()
      expect(generate({ count: 3, allowRepeat: false }, candidates).itemIds).toHaveLength(3)
      expect(() => generate({ count: 1, allowRepeat: false, filters: { itemIds: [2], tags: ['其他'] } }, candidates)).toThrow()
    }
  })
})

describe('hierarchical generation scope compatibility', () => {
  const groups = [
    { id: 1, categoryId: 1, enabledCount: 2, contentMode: 'direct' },
    { id: 2, categoryId: 1, enabledCount: 0, contentMode: 'modules' },
    { id: 3, categoryId: 1, parentGroupId: 2, enabledCount: 3, contentMode: 'direct' },
  ]
  it('requires explicit module expansion for existing category scopes', () => {
    const scope = { kind: 'category', categoryId: 1 }
    expect(generationSourceGroupIds(scope, groups, [], {}, new Set())).toEqual([1])
    expect(generationSourceGroupIds({ ...scope, includeModules: true }, groups, [], {}, new Set())).toEqual([1, 3])
  })
  it('preserves selected IDs and navigation trace when normalizing persisted sources', () => {
    const scope = { kind: 'group', groupId: 3, categoryId: 1,
      itemSelection: { mode: 'selected', itemIds: [] }, selectionPath: { categoryId: 1, libraryId: 2, moduleId: 3 } }
    expect(normalizeGenerationSourceScope(scope, groups, [{ id: 1 }])).toEqual(scope)
    const unavailable = { ...scope, groupId: 99, itemSelection: { mode: 'selected', itemIds: [10] } }
    expect(normalizeGenerationSourceScope(unavailable, groups, [{ id: 1 }])).toBeNull()
    expect(resolveGenerationSourceScopeOnApply(unavailable, null, groups, [{ id: 1 }], 1)).toEqual(unavailable)
    expect(resolveGenerationSourceScopeOnApply(null, unavailable, groups, [{ id: 1 }], 1)).toEqual(unavailable)
  })
})