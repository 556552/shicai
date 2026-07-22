import { describe, expect, it } from 'vitest'
import type { DbConfig, MaterialCategory } from './appSupport'
import {
  materialCategoryParentPreferenceKey,
  readMaterialCategoryParentPreference,
  resolveMaterialCategoryParentPreference,
  writeMaterialCategoryParentPreference,
} from './materialCategoryCreationPreference'

const sqliteConfig: DbConfig = {
  driver: 'sqlite',
  path: '/data/a.sqlite3',
  host: '',
  port: 0,
  user: '',
  password: 'secret-a',
  database: '',
}

const categories = [
  { id: 10, name: '判断推理', parentId: null, sortOrder: 0 },
  { id: 20, name: '图形推理', parentId: 10, sortOrder: 0 },
  { id: 30, name: '样式规律', parentId: 20, sortOrder: 0 },
] as MaterialCategory[]

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  }
}

describe('material category creation preference', () => {
  it('scopes preferences by data source without including passwords', () => {
    const sameSource = { ...sqliteConfig, password: 'secret-b' }
    const anotherSource = { ...sqliteConfig, path: '/data/b.sqlite3' }
    expect(materialCategoryParentPreferenceKey(sameSource)).toBe(materialCategoryParentPreferenceKey(sqliteConfig))
    expect(materialCategoryParentPreferenceKey(anotherSource)).not.toBe(materialCategoryParentPreferenceKey(sqliteConfig))
    expect(materialCategoryParentPreferenceKey(sqliteConfig)).not.toContain('secret-a')
  })

  it('persists the parent id and its complete path', () => {
    const storage = memoryStorage()
    writeMaterialCategoryParentPreference(sqliteConfig, 30, categories, storage)
    expect(readMaterialCategoryParentPreference(sqliteConfig, storage)).toEqual({
      parentId: 30,
      parentPath: '判断推理 › 图形推理 › 样式规律',
    })
  })

  it('recovers a restored category by path when its database id changes', () => {
    const preference = { parentId: 30, parentPath: '判断推理 › 图形推理 › 样式规律' }
    const restored = categories.map((category) => ({ ...category, id: category.id + 100, parentId: category.parentId && category.parentId + 100 }))
    expect(resolveMaterialCategoryParentPreference(preference, restored)).toBe(130)
  })

  it('falls back when the remembered directory was deleted and supports root explicitly', () => {
    expect(resolveMaterialCategoryParentPreference({ parentId: 30, parentPath: '已删除' }, categories.slice(0, 2))).toBeUndefined()
    expect(resolveMaterialCategoryParentPreference({ parentId: null, parentPath: '根分类' }, categories)).toBeNull()
  })
})
