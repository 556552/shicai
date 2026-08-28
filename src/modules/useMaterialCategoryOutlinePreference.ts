import { useCallback, useMemo, useState } from 'react'
import { materialCategoryChildren, materialCategoryPath } from '../materialLibraryCategories'
import type { DbConfig, MaterialCategory } from './appSupport'
import {
  materialCategoryOutlineEntry,
  materialCategoryOutlinePreferenceKey,
  readMaterialCategoryOutlinePreference,
  resolveCollapsedMaterialCategoryIds,
  writeMaterialCategoryOutlinePreference,
  type MaterialCategoryOutlinePreference,
} from './materialCategoryOutlinePreference'

export function useMaterialCategoryOutlinePreference(
  config: DbConfig,
  context: string,
  categories: MaterialCategory[],
) {
  const storageKey = materialCategoryOutlinePreferenceKey(config, context)
  const [storedState, setStoredState] = useState(() => ({
    preference: readMaterialCategoryOutlinePreference(storageKey),
    storageKey,
  }))
  const preference = storedState.storageKey === storageKey
    ? storedState.preference
    : readMaterialCategoryOutlinePreference(storageKey)

  const commit = useCallback((update: (current: MaterialCategoryOutlinePreference) => MaterialCategoryOutlinePreference) => {
    setStoredState((current) => {
      const currentPreference = current.storageKey === storageKey
        ? current.preference
        : readMaterialCategoryOutlinePreference(storageKey)
      return {
        preference: writeMaterialCategoryOutlinePreference(storageKey, update(currentPreference)),
        storageKey,
      }
    })
  }, [storageKey])

  const collapsedCategoryIds = useMemo(() => {
    const resolved = resolveCollapsedMaterialCategoryIds(preference, categories)
    if (preference.collapsed.length > 0) return resolved
    const children = materialCategoryChildren(categories)
    return new Set(
      categories
        .filter((category) => (children.get(category.id) ?? []).length > 0)
        .map((category) => category.id),
    )
  }, [categories, preference])

  const toggleCategory = useCallback((category: MaterialCategory) => {
    const entry = materialCategoryOutlineEntry(categories, category.id)
    commit((current) => {
      const children = materialCategoryChildren(categories)
      const baseline = current.collapsed.length > 0
        ? current.collapsed
        : categories
          .filter((item) => (children.get(item.id) ?? []).length > 0)
          .map((item) => materialCategoryOutlineEntry(categories, item.id))
      const collapsed = baseline.some((candidate) => candidate.id === entry.id || candidate.path === entry.path)
      return {
        ...current,
        collapsed: collapsed
          ? baseline.filter((candidate) => candidate.id !== entry.id && candidate.path !== entry.path)
          : [...baseline, entry],
      }
    })
  }, [categories, commit])

  const revealCategory = useCallback((categoryId: number | null | undefined) => {
    if (categoryId == null) return
    const byId = new Map(categories.map((category) => [category.id, category]))
    const ancestorIds = new Set<number>()
    let current = byId.get(categoryId)
    while (current?.parentId != null && !ancestorIds.has(current.parentId)) {
      ancestorIds.add(current.parentId)
      current = byId.get(current.parentId)
    }
    if (!ancestorIds.size) return
    const ancestorPaths = new Set([...ancestorIds].map((id) => materialCategoryPath(categories, id)))
    commit((preference) => ({
      ...preference,
      collapsed: preference.collapsed.filter((entry) => !ancestorIds.has(entry.id) && !ancestorPaths.has(entry.path)),
    }))
  }, [categories, commit])

  const setSidebarWidth = useCallback((sidebarWidth: number) => {
    commit((current) => ({ ...current, sidebarWidth }))
  }, [commit])

  return {
    collapsedCategoryIds,
    revealCategory,
    setSidebarWidth,
    sidebarWidth: preference.sidebarWidth,
    toggleCategory,
  }
}
