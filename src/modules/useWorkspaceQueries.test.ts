import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AppData, MaterialItem } from './appSupport'
import { DEFAULT_MATERIAL_SORT_MODE } from './materialSequence'
import querySource from './useWorkspaceQueries.ts?raw'
import {
  createMaterialQueryIndex,
  queryLocalMaterials,
  useWorkspaceQueries,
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
  sortMode: DEFAULT_MATERIAL_SORT_MODE,
  sourceFilter: '',
  statusFilter: 'all',
  tagFilter: '',
  typeFilter: 'all',
  weightFilter: 'all',
}

function workspaceView(items: MaterialItem[], options: { paged?: boolean; tagStats?: AppData['tagStats'] } = {}) {
  let view!: ReturnType<typeof useWorkspaceQueries>['material']['view']
  const data = {
    items, groups: [{ id: 1 }], history: [], historyPage: {},
    materialPage: options.paged === false ? undefined : {},
    tagStats: options.tagStats ?? [],
  } as unknown as AppData
  function Probe() {
    view = useWorkspaceQueries({ data, selectedGroupId: 1 }).material.view
    return null
  }
  renderToStaticMarkup(createElement(Probe))
  return view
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
    expect(queryLocalMaterials(index, { ...baseQuery, sortMode: 'weight_desc' }).map((item) => item.id)).toEqual([2, 3, 1])
    expect(queryLocalMaterials(index, { ...baseQuery, statusFilter: 'enabled' }).map((item) => item.id)).toEqual([3, 1])
  })

  it('keeps library sequence numbers when searching and still pins favorites first', () => {
    const items = [
      material({ id: 1, favorite: true, title: '最早', value: '资料甲' }),
      material({ id: 2, title: '中间', value: '资料乙' }),
      material({ id: 3, pinned: true, title: '最晚', value: '资料甲补充' }),
    ].map((item, index) => ({ ...item, sequenceNumber: index + 1 }))
    const result = queryLocalMaterials(createMaterialQueryIndex(items), { ...baseQuery, keyword: '资料甲' })
    expect(result.map((item) => item.id)).toEqual([3, 1])
    expect(result.map((item) => item.sequenceNumber)).toEqual([3, 1])
  })

  it('does not scan paged material bodies when aggregate tag statistics are ready', () => {
    const item = material({ sourceMeta: { sourceFileName: 'Alpha.md' } })
    const readBody = vi.fn(() => '很长的正文 #正文标签')
    Object.defineProperty(item, 'value', { get: readBody })
    const view = workspaceView([item], { tagStats: [{ name: '聚合标签', materialCount: 1 }] as AppData['tagStats'] })
    expect(readBody).not.toHaveBeenCalled()
    expect(view.currentItems[0]).toBe(item)
    expect(view.filteredItems[0]).toBe(item)
    expect(view.enabledItems[0]).toBe(item)
    expect(view.tagOptions).toEqual(['聚合标签'])
    expect(view.sourceOptions).toEqual(['Alpha.md'])
  })

  it('keeps body tags and source options before aggregate tags arrive and in local fallback', () => {
    const serializeSource = vi.fn(() => ({ sourceFileName: 'Alpha.md' }))
    const sourceMeta = { sourceFileName: 'Alpha.md', toJSON: serializeSource }
    const items = [material({ value: '正文 #正文标签', tags: ['显式标签'], sourceMeta })]
    const paged = workspaceView(items)
    expect(new Set(paged.tagOptions)).toEqual(new Set(['正文标签', '显式标签']))
    expect(paged.sourceOptions).toEqual(['Alpha.md'])
    expect(serializeSource).not.toHaveBeenCalled()
    const local = workspaceView(items, { paged: false })
    expect(local.tagOptions).toEqual(paged.tagOptions)
    expect(local.sourceOptions).toEqual(paged.sourceOptions)
    expect(local.filteredItems.map((item) => item.id)).toEqual(paged.filteredItems.map((item) => item.id))
    expect(serializeSource).toHaveBeenCalledOnce()
  })

  it('uses debounced query values and narrow data dependencies in the hook', () => {
    expect(querySource).toContain('keyword: materialSearch.query')
    expect(querySource).not.toContain('keyword: materialSearch.value')
    expect(querySource).toContain('[materialItems, materialPage, selectedGroupId]')
    expect(querySource).toContain('[currentItems, materialPage, materialQueryIndex, tagStats]')
  })

  it('normalizes the tag keyword once before scanning indexed items', () => {
    expect(querySource).toContain("const tagKeyword = keyword.replace(/^#/, '')")
    expect(querySource).toContain('tag.includes(tagKeyword)')
    expect(querySource).not.toContain("tag.includes(keyword.replace(/^#/, ''))")
  })
})
