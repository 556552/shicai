import { describe, expect, it } from 'vitest'
import { defaultMaterialQueryKey, materialQueryKey } from './appStateHelpers'
import type { MaterialItem, MaterialQueryPayload } from './appSupport'
import { createMaterialQueryIndex, queryLocalMaterials, type LocalMaterialQuery } from './useWorkspaceQueries'

const query: LocalMaterialQuery = { keyword: '', sortMode: 'created_desc', sourceFilter: '', statusFilter: 'all', tagFilter: '', typeFilter: 'all', weightFilter: 'all' }

describe('material creation windows', () => {
  it('filters the local fallback by creation time with an inclusive boundary and resets to all time', () => {
    const now = Date.parse('2026-10-26T12:00:00Z')
    const items = [1, 30, 31].map((days, index) => ({ id: index + 1, groupId: 1, itemType: 'text', revision: 1, title: null, contentHash: null, assetCount: 0, value: `${days}天前`, enabled: index !== 1, weight: 1, tags: [], createdAt: new Date(now - days * 86_400_000).toISOString(), updatedAt: new Date(now).toISOString() } as MaterialItem))
    const index = createMaterialQueryIndex(items)
    expect(queryLocalMaterials(index, { ...query, createdWithinDays: 30 }, now).map((item) => item.id)).toEqual([1, 2])
    expect(queryLocalMaterials(index, { ...query, createdWithinDays: 7 }, now).map((item) => item.id)).toEqual([1])
    expect(queryLocalMaterials(index, { ...query, createdWithinDays: null }, now)).toHaveLength(3)
    expect(queryLocalMaterials(index, query, now)).toHaveLength(3)
  })

  it('isolates request keys so changing the window fetches a fresh first page', () => {
    const payload: MaterialQueryPayload = { groupId: 1, searchTerm: '', statusFilter: 'all', typeFilter: 'all', weightFilter: 'all', tagFilter: '', sourceFilter: '', sortMode: 'created_desc', limit: 120, offset: 0 }
    expect(materialQueryKey(payload)).toBe(defaultMaterialQueryKey(1))
    expect(materialQueryKey({ ...payload, createdWithinDays: 30 })).not.toBe(materialQueryKey(payload))
    expect(materialQueryKey({ ...payload, createdWithinDays: 7 })).not.toBe(materialQueryKey({ ...payload, createdWithinDays: 30 }))
  })
})