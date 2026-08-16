import { describe, expect, it } from 'vitest'
import type { MaterialItem } from './appSupport'
import querySource from './useWorkspaceQueries.ts?raw'
import {
  createMaterialQueryIndex,
  queryLocalMaterials,
  type LocalMaterialQuery,
} from './useWorkspaceQueries'

function material(overrides: Partial<MaterialItem>): MaterialItem {
  return {
    assetCount: 0,
    contentHash: null,
    createdAt: '2026-08-01 10:00:00',
    enabled: true,
    groupId: 1,
    id: 1,
    itemType: 'text',
    revision: 1,
    tags: [],
    title: null,
    updatedAt: '2026-08-01 10:00:00',
    value: '',
    weight: 1,
    ...overrides,
  }
}

const baseQuery: LocalMaterialQuery = {
  keyword: '',
  sortMode: 'updated_desc',
  sourceFilter: '',
  statusFilter: 'all',
  tagFilter: '',
  typeFilter: 'all',
  weightFilter: 'all',
}

describe('workspace local query performance', () => {
  it('precomputes expensive source, tag, type and time search fields once per item set', () => {
    const items = [
      material({
        id: 1,
        sourceMeta: { sourceFileName: 'Alpha.md' },
        tags: ['重点'],
        title: '第一条',
        updatedAt: '2026-08-01 10:00:00',
        value: '正文',
      }),
      material({
        id: 2,
        enabled: false,
        itemType: 'image',
        sourceMeta: { sourceFileName: 'Beta.png' },
        updatedAt: '2026-08-02 10:00:00',
        value: '第二条',
        weight: 3,
      }),
      material({
        id: 3,
        tags: ['其他'],
        title: '正文中提到重点，但不是重点标签',
        value: '重点内容',
      }),
    ]
    const index = createMaterialQueryIndex(items)

    expect(queryLocalMaterials(index, { ...baseQuery, keyword: 'alpha' }).map((item) => item.id)).toEqual([1])
    expect(queryLocalMaterials(index, { ...baseQuery, sourceFilter: 'BETA' }).map((item) => item.id)).toEqual([2])
    expect(queryLocalMaterials(index, { ...baseQuery, tagFilter: '重点' }).map((item) => item.id)).toEqual([1])
    expect(queryLocalMaterials(index, { ...baseQuery, keyword: '#重点' }).map((item) => item.id)).toEqual([1])
    expect(queryLocalMaterials(index, { ...baseQuery, sortMode: 'weight_desc' }).map((item) => item.id)).toEqual([2, 1, 3])
    expect(queryLocalMaterials(index, { ...baseQuery, statusFilter: 'enabled' }).map((item) => item.id)).toEqual([1, 3])
  })

  it('uses debounced query values and narrow data dependencies in the hook', () => {
    expect(querySource).toContain('keyword: materialSearch.query')
    expect(querySource).not.toContain('keyword: materialSearch.value')
    expect(querySource).toContain('[materialItems, selectedGroupId]')
    expect(querySource).toContain('[materialQueryIndex, tagStats]')
  })
})
