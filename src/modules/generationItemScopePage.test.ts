import { describe, expect, it } from 'vitest'
import { generationItemScopeBrowse, generationItemScopePageQuery } from './generationItemScopePage'
import type { MaterialCategory, MaterialGroup, MaterialItem, PagedResult } from './appSupport'

const groups = [1, 2].map((id) => ({ id, name: `库${id}`, categoryId: 1, itemCount: 2, enabledCount: 2,
  displayConfig: {}, createdAt: '', updatedAt: '', contentMode: 'direct' as const }))
const categories = [{ id: 1 }, { id: 2 }] as MaterialCategory[]
const source = { kind: 'category' as const, categoryId: 1, itemSelection: { mode: 'selected' as const, itemIds: [101] } }

describe('generation item scope browsing', () => {
  it('replaces a removed browsing group and gives its page a different query key', () => {
    const before = generationItemScopeBrowse(source, groups, categories, 1, '')
    const after = generationItemScopeBrowse(source, groups.slice(1), categories, 1, '')
    expect(after.groupId).toBe(2)
    expect(after.key).not.toBe(before.key)
    expect(source.itemSelection.itemIds).toEqual([101])
    expect(generationItemScopeBrowse(source, [], categories, 1, '').groupId).toBeNull()
  })

  it('invalidates pages on source and search changes even if the same browsing group survives', () => {
    const before = generationItemScopeBrowse(source, groups, categories, 1, '')
    expect(generationItemScopeBrowse({ kind: 'group', groupId: 1, categoryId: 1 }, groups, categories, 1, '').key).not.toBe(before.key)
    expect(generationItemScopeBrowse(source, groups, categories, 1, 'new query').key).not.toBe(before.key)
    expect(generationItemScopeBrowse({ ...source, categoryId: 2 }, groups, categories, 1, '').groupId).toBeNull()
    expect(generationItemScopeBrowse(source, [{ ...groups[0], lastUpdatedAt: 'changed' }, groups[1]], categories, 1, '').key).not.toBe(before.key)
  })

  it('does not browse modules whose parent is unavailable', () => {
    const catalog = [{ ...groups[0], contentMode: 'modules', archived: true }, { ...groups[1], parentGroupId: 1 }] as MaterialGroup[]
    expect(generationItemScopeBrowse({ kind: 'smartView', smartViewId: 9 }, catalog, categories, 2, '').leaves).toEqual([])
    const moved = [{ ...groups[0], contentMode: 'modules' }, { ...groups[1], parentGroupId: 1 }] as MaterialGroup[]
    expect(generationItemScopeBrowse({ kind: 'group', groupId: 2, categoryId: 1, selectionPath: { categoryId: 1, libraryId: 9, moduleId: 2 } }, moved, categories, 2, '').leaves).toEqual([])
  })
})

it('builds an append retry from the unchanged cursor and offset, independently of save retries', () => {
  const page = { items: [{ id: 101 }, { id: 102 }], offset: 0, limit: 2, total: 3, hasMore: true, nextCursor: 'next-material-page' } as PagedResult<MaterialItem>
  const first = generationItemScopePageQuery(1, '')
  const append = generationItemScopePageQuery(1, '', page)
  expect(first).toMatchObject({ offset: 0, groupId: 1 })
  expect(first).not.toHaveProperty('cursor')
  expect(append).toMatchObject({ offset: 2, cursor: 'next-material-page' })
  expect(generationItemScopePageQuery(1, '', page)).toEqual(append)
})