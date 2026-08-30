import { useCallback, useMemo, useState } from 'react'
import { createMaterialCategoryIndex, type MaterialCategoryIndex } from '../materialLibraryCategories'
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
  categoryIndex?: MaterialCategoryIndex,
) {
  const resolvedCategoryIndex = useMemo(
    () => categoryIndex ?? createMaterialCategoryIndex(categories),
    [categories, categoryIndex],
  )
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
    const resolved = resolveCollapsedMaterialCategoryIds(preference, categories, resolvedCategoryIndex)
    if (preference.collapsed.length > 0) return resolved
    return new Set(
      categories
        .filter((category) => resolvedCategoryIndex.hasChildren(category.id))
        .map((category) => category.id),
    )
  }, [categories, preference, resolvedCategoryIndex])

  const toggleCategory = useCallback((category: MaterialCategory) => {
    const entry = materialCategoryOutlineEntry(categories, category.id, resolvedCategoryIndex)
    commit((current) => {
      const baseline = current.collapsed.length > 0
        ? current.collapsed
        : categories
          .filter((item) => resolvedCategoryIndex.hasChildren(item.id))
          .map((item) => materialCategoryOutlineEntry(categories, item.id, resolvedCategoryIndex))
      const collapsed = baseline.some((candidate) => candidate.id === entry.id || candidate.path === entry.path)
      return {
        ...current,
        collapsed: collapsed
          ? baseline.filter((candidate) => candidate.id !== entry.id && candidate.path !== entry.path)
          : [...baseline, entry],
      }
    })
  }, [categories, commit, resolvedCategoryIndex])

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
    const ancestorPaths = new Set([...ancestorIds].map((id) => resolvedCategoryIndex.path(id)))
    commit((preference) => ({
      ...preference,
      collapsed: preference.collapsed.filter((entry) => !ancestorIds.has(entry.id) && !ancestorPaths.has(entry.path)),
    }))
  }, [categories, commit, resolvedCategoryIndex])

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
