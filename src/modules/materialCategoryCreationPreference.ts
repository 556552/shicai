import { createMaterialCategoryIndex, type MaterialCategoryIndex } from '../materialLibraryCategories'
import type { DbConfig, MaterialCategory } from './appSupport'

const STORAGE_PREFIX = 'random-token-studio-material-category-parent-v1'

type StorageReader = Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>

export type MaterialCategoryParentPreference = {
  parentId: number | null
  parentPath: string
}

function dataSourceScope(config: DbConfig) {
  return config.driver === 'sqlite'
    ? ['sqlite', config.path.trim()]
    : ['mysql', config.host.trim(), config.port, config.user.trim(), config.database.trim()]
}

export function materialCategoryParentPreferenceKey(config: DbConfig) {
  // 密码不参与作用域，避免偏好存储包含敏感信息。
  return `${STORAGE_PREFIX}:${encodeURIComponent(JSON.stringify(dataSourceScope(config)))}`
}

function browserStorage(): StorageReader | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function readMaterialCategoryParentPreference(config: DbConfig, storage = browserStorage()) {
  if (!storage) return null
  try {
    const value: unknown = JSON.parse(storage.getItem(materialCategoryParentPreferenceKey(config)) ?? 'null')
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const source = value as Record<string, unknown>
    const parentId = source.parentId
    if (parentId !== null && (typeof parentId !== 'number' || !Number.isInteger(parentId) || parentId <= 0)) return null
    if (typeof source.parentPath !== 'string') return null
    return { parentId, parentPath: source.parentPath.slice(0, 4000) }
  } catch {
    return null
  }
}

export function writeMaterialCategoryParentPreference(
  config: DbConfig,
  parentId: number | null,
  categories: MaterialCategory[],
  storage = browserStorage(),
  categoryIndex: MaterialCategoryIndex = createMaterialCategoryIndex(categories),
) {
  const preference: MaterialCategoryParentPreference = {
    parentId,
    parentPath: parentId === null ? '根分类' : categoryIndex.path(parentId),
  }
  if (!storage) return preference
  try {
    storage.setItem(materialCategoryParentPreferenceKey(config), JSON.stringify(preference))
  } catch {
    // 本机偏好不可用时仍保留当前会话的连续新增能力。
  }
  return preference
}

export function removeMaterialCategoryParentPreference(config: DbConfig, storage = browserStorage()) {
  if (!storage) return
  try {
    storage.removeItem(materialCategoryParentPreferenceKey(config))
  } catch {
    // 清理失败不会影响分类创建主流程。
  }
}

/** Returns undefined only when the remembered directory no longer exists. */
export function resolveMaterialCategoryParentPreference(
  preference: MaterialCategoryParentPreference | null,
  categories: MaterialCategory[],
  categoryIndex: MaterialCategoryIndex = createMaterialCategoryIndex(categories),
): number | null | undefined {
  if (!preference) return undefined
  if (preference.parentId === null) return null
  if (categories.some((category) => category.id === preference.parentId)) return preference.parentId
  if (!preference.parentPath) return undefined
  const matches = categories.filter(
    (category) => categoryIndex.path(category.id) === preference.parentPath,
  )
  return matches.length === 1 ? matches[0].id : undefined
}
