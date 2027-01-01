import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createMaterialCategoryIndex, type MaterialCategoryIndex } from '../materialLibraryCategories'
import type { AppSettings, DbConfig, MaterialCategory } from './appSupport'
import {
  materialCategoryOutlineEntry,
  materialCategoryOutlinePreferenceKey,
  readMaterialCategoryOutlinePreference,
  resolveCollapsedMaterialCategoryIds,
  writeMaterialCategoryOutlinePreference,
  type MaterialCategoryOutlinePreference,
} from './materialCategoryOutlinePreference'

type MaterialOutline = NonNullable<AppSettings['materialOutline']>
export type MaterialOutlineSync = {
  value: AppSettings['materialOutline']
  save: (outline: MaterialOutline) => unknown
}

export function useMaterialCategoryOutlinePreference(
  config: DbConfig,
  context: string,
  categories: MaterialCategory[],
  categoryIndex?: MaterialCategoryIndex,
  sync?: MaterialOutlineSync,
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
  // 连续点击时基于未回写的最新快照继续修改，避免较早的请求覆盖后续操作。
  const [pending, setPending] = useState<{ storageKey: string; value: MaterialOutline } | null>(null)
  const pendingRef = useRef(pending)
  useEffect(() => {
    // 服务端确认后重新跟随共享设置，切换数据源时也释放旧快照。
    if (!pending || pendingRef.current !== pending) return
    if (pending.storageKey === storageKey && JSON.stringify(sync?.value) !== JSON.stringify(pending.value)) return
    pendingRef.current = null
    setPending(null)
  }, [pending, storageKey, sync?.value])
  const outline = pending?.storageKey === storageKey ? pending.value : sync?.value
  const preference = storedState.storageKey === storageKey
    ? storedState.preference
    : readMaterialCategoryOutlinePreference(storageKey)

  const commit = useCallback((update: (current: MaterialCategoryOutlinePreference) => MaterialCategoryOutlinePreference, branch?: [string, boolean]) => {
    // 事件内单次计算并落盘，避免 StrictMode 重放 updater 时把新数据源的展开状态反向切回。
    const current = storedStateRef.current
    const currentPreference = current.storageKey === storageKey
      ? current.preference
      : readMaterialCategoryOutlinePreference(storageKey)
    const active = pendingRef.current?.storageKey === storageKey ? pendingRef.current.value : sync?.value
    const base = active ? {
      ...currentPreference,
      collapsed: active.collapsedIds.map((id) => materialCategoryOutlineEntry(categories, id, resolvedCategoryIndex)),
    } : currentPreference
    const updated = update(base)
    if (branch || (sync && updated.collapsed !== base.collapsed)) {
      const branches = { ...active?.branches }
      if (branch) branches[branch[0]] = branch[1]
      const collapsedIds = [...resolveCollapsedMaterialCategoryIds(updated, categories, resolvedCategoryIndex)]
      const snapshot = { storageKey, value: { collapsedIds, branches } }
      pendingRef.current = snapshot
      setPending(snapshot)
      void sync?.save(snapshot.value)
    }
    const next = {
      preference: writeMaterialCategoryOutlinePreference(storageKey, updated),
      storageKey,
    }
    storedStateRef.current = next
    setStoredState(next)
  }, [storageKey, categories, resolvedCategoryIndex, sync])

  const collapsedCategoryIds = useMemo(
    () => outline ? new Set(outline.collapsedIds) : resolveCollapsedMaterialCategoryIds(preference, categories, resolvedCategoryIndex),
    [categories, preference, resolvedCategoryIndex, outline],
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
    branches: outline?.branches ?? {},
    setBranch: (key: string, expanded: boolean) => commit((current) => current, [key, expanded]),
    collapsedCategoryIds,
    revealCategory,
    setSidebarWidth,
    sidebarWidth: preference.sidebarWidth,
    toggleCategory,
  }
}
