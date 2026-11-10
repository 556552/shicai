import { createMaterialCategoryIndex, type MaterialCategoryIndex } from '../materialLibraryCategories'
import type { DbConfig, MaterialCategory } from './appSupport'

const STORAGE_PREFIX = 'random-token-studio-material-category-outline-v1'

export const MATERIAL_CATEGORY_SIDEBAR_MIN_WIDTH = 220
export const MATERIAL_CATEGORY_SIDEBAR_DEFAULT_WIDTH = 260
export const MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH = 360

type StorageReader = Pick<Storage, 'getItem' | 'setItem'>

export type MaterialCategoryOutlineEntry = {
  id: number
  path: string
}

export type MaterialCategoryOutlinePreference = {
  /** null 表示尚未设置；空数组表示用户已经展开全部分类。 */
  collapsed: MaterialCategoryOutlineEntry[] | null
  sidebarWidth: number
}

function dataSourceScope(config: DbConfig) {
  return config.driver === 'sqlite'
    ? ['sqlite', config.path.trim()]
    : ['mysql', config.host.trim(), config.port, config.user.trim(), config.database.trim()]
}

export function materialCategoryOutlinePreferenceKey(config: DbConfig, context: string) {
  // 密码不参与本机视图偏好，context 用于隔离素材库与生成选择器。
  return `${STORAGE_PREFIX}:${encodeURIComponent(context)}:${encodeURIComponent(JSON.stringify(dataSourceScope(config)))}`
}

function browserStorage(): StorageReader | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function clampMaterialCategorySidebarWidth(value: number) {
  if (!Number.isFinite(value)) return MATERIAL_CATEGORY_SIDEBAR_DEFAULT_WIDTH
  return Math.min(MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH, Math.max(MATERIAL_CATEGORY_SIDEBAR_MIN_WIDTH, Math.round(value)))
}

function normalizePreference(value: unknown): MaterialCategoryOutlinePreference {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  const collapsedSource = Array.isArray(source.collapsed) ? source.collapsed : []
  // 折叠项对应完整目录，截断会让一次操作意外展开其余分支。
  const collapsed = collapsedSource.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return []
    const candidate = entry as Record<string, unknown>
    if (typeof candidate.id !== 'number' || !Number.isInteger(candidate.id) || candidate.id <= 0) return []
    if (typeof candidate.path !== 'string' || !candidate.path.trim()) return []
    return [{ id: candidate.id, path: candidate.path.trim().slice(0, 4000) }]
  })
  return {
    collapsed: Array.isArray(source.collapsed) ? collapsed : null,
    sidebarWidth: clampMaterialCategorySidebarWidth(Number(source.sidebarWidth)),
  }
}

export function readMaterialCategoryOutlinePreference(
  storageKey: string,
  storage = browserStorage(),
) {
  if (!storage) return normalizePreference(null)
  try {
    return normalizePreference(JSON.parse(storage.getItem(storageKey) ?? 'null'))
  } catch {
    return normalizePreference(null)
  }
}

export function writeMaterialCategoryOutlinePreference(
  storageKey: string,
  preference: MaterialCategoryOutlinePreference,
  storage = browserStorage(),
) {
  const normalized = normalizePreference(preference)
  if (!storage) return normalized
  try {
    storage.setItem(storageKey, JSON.stringify(normalized))
  } catch {
    // 本机存储不可用时保留当前会话状态，不阻断分类操作。
  }
  return normalized
}

export function resolveCollapsedMaterialCategoryIds(
  preference: MaterialCategoryOutlinePreference,
  categories: MaterialCategory[],
  categoryIndex = createMaterialCategoryIndex(categories),
) {
  if (preference.collapsed === null) {
    return new Set(categories.filter((category) => categoryIndex.hasChildren(category.id)).map((category) => category.id))
  }
  const categoryIds = new Set(categories.map((category) => category.id))
  const idsByPath = new Map<string, number[]>()
  for (const category of categories) {
    const path = categoryIndex.path(category.id)
    idsByPath.set(path, [...(idsByPath.get(path) ?? []), category.id])
  }
  const resolved = new Set<number>()
  for (const entry of preference.collapsed) {
    if (categoryIds.has(entry.id)) {
      resolved.add(entry.id)
      continue
    }
    const matches = idsByPath.get(entry.path) ?? []
    if (matches.length === 1) resolved.add(matches[0])
  }
  return resolved
}

export function materialCategoryOutlineEntry(
  categories: MaterialCategory[],
  categoryId: number,
  categoryIndex: MaterialCategoryIndex = createMaterialCategoryIndex(categories),
) {
  return {
    id: categoryId,
    path: categoryIndex.path(categoryId),
  }
}
