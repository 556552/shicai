import { useCallback, useMemo, useRef, useState } from 'react'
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
  const storedStateRef = useRef(storedState)
  const preference = storedState.storageKey === storageKey
    ? storedState.preference
    : readMaterialCategoryOutlinePreference(storageKey)

  const commit = useCallback((update: (current: MaterialCategoryOutlinePreference) => MaterialCategoryOutlinePreference) => {
    // 事件内单次计算并落盘，避免 StrictMode 重放 updater 时把新数据源的展开状态反向切回。
    const current = storedStateRef.current
    const currentPreference = current.storageKey === storageKey
      ? current.preference
      : readMaterialCategoryOutlinePreference(storageKey)
    const next = {
      preference: writeMaterialCategoryOutlinePreference(storageKey, update(currentPreference)),
      storageKey,
    }
    storedStateRef.current = next
    setStoredState(next)
  }, [storageKey])

  const collapsedCategoryIds = useMemo(
    () => resolveCollapsedMaterialCategoryIds(preference, categories, resolvedCategoryIndex),
    [categories, preference, resolvedCategoryIndex],
  )
  const defaultCollapsed = useMemo(() => categories
    .filter((category) => resolvedCategoryIndex.hasChildren(category.id))
    .map((category) => materialCategoryOutlineEntry(categories, category.id, resolvedCategoryIndex)),
  [categories, resolvedCategoryIndex])

  const toggleCategory = useCallback((category: MaterialCategory) => {
    const entry = materialCategoryOutlineEntry(categories, category.id, resolvedCategoryIndex)
    commit((current) => {
      const baseline = current.collapsed ?? defaultCollapsed
      const collapsed = baseline.some((candidate) => candidate.id === entry.id || candidate.path === entry.path)
      return {
        ...current,
        collapsed: collapsed
          ? baseline.filter((candidate) => candidate.id !== entry.id && candidate.path !== entry.path)
          : [...baseline, entry],
      }
    })
  }, [categories, commit, defaultCollapsed, resolvedCategoryIndex])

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
      collapsed: (preference.collapsed ?? defaultCollapsed).filter((entry) => !ancestorIds.has(entry.id) && !ancestorPaths.has(entry.path)),
    }))
  }, [categories, commit, defaultCollapsed, resolvedCategoryIndex])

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
