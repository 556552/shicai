import { describe, expect, it } from 'vitest'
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
})
