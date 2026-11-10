import { describe, expect, it } from 'vitest'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import type { DbConfig, MaterialCategory } from './appSupport'
import {
  MATERIAL_CATEGORY_SIDEBAR_DEFAULT_WIDTH,
  MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH,
  MATERIAL_CATEGORY_SIDEBAR_MIN_WIDTH,
  clampMaterialCategorySidebarWidth,
  materialCategoryOutlinePreferenceKey,
  readMaterialCategoryOutlinePreference,
  resolveCollapsedMaterialCategoryIds,
  writeMaterialCategoryOutlinePreference,
} from './materialCategoryOutlinePreference'

class MemoryStorage {
  values = new Map<string, string>()
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

const config: DbConfig = {
  driver: 'mysql',
  path: '',
  host: '127.0.0.1',
  port: 3306,
  user: 'tester',
  password: 'secret',
  database: 'materials',
}

const categories = [
  { id: 1, name: '判断推理', parentId: null, sortOrder: 0 },
  { id: 2, name: '图形推理', parentId: 1, sortOrder: 0 },
] as MaterialCategory[]

describe('material category outline preference', () => {
  it('scopes state without persisting database passwords', () => {
    const key = materialCategoryOutlinePreferenceKey(config, 'library')
    expect(key).not.toContain('secret')
    expect(key).not.toBe(materialCategoryOutlinePreferenceKey(config, 'generator'))
  })

  it('normalizes sidebar width and malformed storage values', () => {
    expect(clampMaterialCategorySidebarWidth(Number.NaN)).toBe(MATERIAL_CATEGORY_SIDEBAR_DEFAULT_WIDTH)
    expect(clampMaterialCategorySidebarWidth(1)).toBe(MATERIAL_CATEGORY_SIDEBAR_MIN_WIDTH)
    expect(clampMaterialCategorySidebarWidth(999)).toBe(MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH)
    const storage = new MemoryStorage()
    storage.setItem('outline', JSON.stringify({ collapsed: [{ id: -1, path: 2 }], sidebarWidth: 999 }))
    expect(readMaterialCategoryOutlinePreference('outline', storage)).toEqual({
      collapsed: [],
      sidebarWidth: MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH,
    })
  })

  it('distinguishes the initial collapsed outline from an explicitly expanded outline', () => {
    const storage = new MemoryStorage()
    const initial = readMaterialCategoryOutlinePreference('outline', storage)
    expect([...resolveCollapsedMaterialCategoryIds(initial, categories)]).toEqual([1])
    writeMaterialCategoryOutlinePreference('outline', { ...initial, collapsed: [] }, storage)
    expect([...resolveCollapsedMaterialCategoryIds(readMaterialCategoryOutlinePreference('outline', storage), categories)]).toEqual([])
  })

  it('restores collapsed nodes by id and falls back to a unique path', () => {
    const storage = new MemoryStorage()
    const preference = writeMaterialCategoryOutlinePreference('outline', {
      collapsed: [{ id: 99, path: '判断推理 › 图形推理' }],
      sidebarWidth: 280,
    }, storage)
    expect([...resolveCollapsedMaterialCategoryIds(preference, categories)]).toEqual([2])
    expect(readMaterialCategoryOutlinePreference('outline', storage)).toEqual(preference)
  })

  it.each([false, true])('preserves large-directory collapse state (storage unavailable: %s)', (storageFails) => {
    const directory = Array.from({ length: 2500 }, (_, index) => [
      { id: index * 2 + 1, name: `分类 ${index}`, parentId: null, sortOrder: index },
      { id: index * 2 + 2, name: '子分类', parentId: index * 2 + 1, sortOrder: 0 },
    ]).flat() as MaterialCategory[]
    const index = createMaterialCategoryIndex(directory)
    const initial = { collapsed: null, sidebarWidth: 260 }
    const collapsed = [...resolveCollapsedMaterialCategoryIds(initial, directory, index)]
      .map((id) => ({ id, path: index.path(id) }))
    const storage = storageFails ? { getItem: () => null, setItem: () => { throw new Error('storage unavailable') } } : new MemoryStorage()
    // 打开第一项只能改变该项；超过旧截断位置的分支也必须继续支持折叠和恢复。
    const expected = collapsed.slice(1)
    let preference = writeMaterialCategoryOutlinePreference('large-outline', { ...initial, collapsed: expected }, storage)
    expect(preference.collapsed).toHaveLength(expected.length)
    expect([...resolveCollapsedMaterialCategoryIds(preference, directory, index)]).toEqual(expected.map((entry) => entry.id))
    const last = expected.at(-1)!
    preference = writeMaterialCategoryOutlinePreference('large-outline', { ...preference, collapsed: expected.filter((entry) => entry.id !== last.id) }, storage)
    expect(resolveCollapsedMaterialCategoryIds(preference, directory, index).has(last.id)).toBe(false)
    preference = writeMaterialCategoryOutlinePreference('large-outline', { ...preference, collapsed: [...preference.collapsed!, last] }, storage)
    expect([...resolveCollapsedMaterialCategoryIds(preference, directory, index)]).toEqual(expected.map((entry) => entry.id))
    if (!storageFails) expect(readMaterialCategoryOutlinePreference('large-outline', storage)).toEqual(preference)
  })
})
