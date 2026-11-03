import { useEffect, useRef, useState } from 'react'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  moveWorkspaceModuleInOrder,
  reorderWorkspaceModuleInOrder,
  readRecentOpenEntries,
  readStoredInspectorModes,
  readStoredWorkspaceModuleOrder,
  rememberRecentOpenEntry,
  quickToggleThemeMode,
  resolveThemeMode,
  writeRecentOpenEntries,
  writeStoredInspectorModes,
  writeStoredThemeMode,
  writeStoredWorkspaceModuleOrder,
  type RecentOpenEntry,
  type InspectorMode,
  type UserThemeMode,
} from './userExperience'
import type { WorkspaceModule } from './workspaceRegistry'
import { APPEARANCE_STORAGE_KEY, applyStoredAppearance } from './appearanceRuntime'

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => Pick<ViewTransition, 'ready' | 'finished'>
}

/**
 * 主题切换改的是整页配色，逐个属性写 transition 既盖不全（伪元素、SVG、canvas 都漏），
 * 也会在切换瞬间让上百个元素同时进入过渡。View Transition 用整页快照做一次交叉淡入，
 * 只有一层动画，动画曲线与时长写在 apple-motion.css 里。
 * 不支持该 API 或用户降低了动态效果时直接切换——主题必须切得成，转场只是锦上添花。
 */
export function startThemeViewTransition(applyTheme: () => void) {
  const viewTransitionDocument = document as ViewTransitionDocument
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  if (reduceMotion || typeof viewTransitionDocument.startViewTransition !== 'function') {
    applyTheme()
    return
  }
  const transition = viewTransitionDocument.startViewTransition(applyTheme)
  // 快速连续切换会跳过旧动画，ready 拒绝并不代表主题更新失败。
  void transition.ready.catch(() => undefined)
  void transition.finished.catch((error: unknown) => {
    console.error('主题切换失败', error)
  })
}

export type UseExperiencePreferencesOptions = {
  themeMode: UserThemeMode
  onThemeModeChange: (mode: UserThemeMode) => void
}

export function useExperiencePreferences({
  themeMode,
  onThemeModeChange,
}: UseExperiencePreferencesOptions) {
  const [workspaceModuleOrder, setWorkspaceModuleOrder] = useState<WorkspaceModule[]>(readStoredWorkspaceModuleOrder)
  const [recentOpenEntries, setRecentOpenEntries] = useState<RecentOpenEntry[]>(readRecentOpenEntries)
  const [inspectorModes, setInspectorModes] = useState<Partial<Record<WorkspaceModule, InspectorMode>>>(readStoredInspectorModes)
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true,
  )
  const resolvedThemeMode = resolveThemeMode(themeMode, systemPrefersDark)
  const themeAppliedRef = useRef(false)
  useEffect(() => {
    applyStoredAppearance()
    const sync = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) applyStoredAppearance()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  useEffect(() => {
    const root = document.documentElement
    // 镜像到本地，供 index.html 的首帧脚本下次冷启动时读取。
    writeStoredThemeMode(themeMode)
    const applyTheme = () => {
      if (themeMode === 'system') {
        root.removeAttribute('data-theme')
        applyStoredAppearance()
        return
      }
      root.setAttribute('data-theme', themeMode)
      applyStoredAppearance()
    }
    // 首次应用只是与首帧脚本已经画好的结果对齐，没有像素变化，不该走一次转场。
    if (!themeAppliedRef.current) {
      themeAppliedRef.current = true
      applyTheme()
      return
    }
    startThemeViewTransition(applyTheme)
  }, [themeMode])

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!query) return
    const syncSystemTheme = () => {
      setSystemPrefersDark(query.matches)
      applyStoredAppearance()
    }
    syncSystemTheme()
    query.addEventListener('change', syncSystemTheme)
    return () => query.removeEventListener('change', syncSystemTheme)
  }, [])

  function rememberRecentOpen(entry: Omit<RecentOpenEntry, 'openedAt'>) {
    setRecentOpenEntries((current) => {
      const next = rememberRecentOpenEntry(current, {
        ...entry,
        openedAt: new Date().toISOString(),
      })
      writeRecentOpenEntries(next)
      return next
    })
  }

  function toggleThemeMode() {
    onThemeModeChange(quickToggleThemeMode(themeMode, systemPrefersDark))
  }

  function moveWorkspaceModulePreference(module: WorkspaceModule, direction: -1 | 1) {
    setWorkspaceModuleOrder((current) => {
      const next = moveWorkspaceModuleInOrder(current, module, direction)
      writeStoredWorkspaceModuleOrder(next)
      return next
    })
  }

  function reorderWorkspaceModulePreference(source: WorkspaceModule, target: WorkspaceModule, position: 'before' | 'after') {
    setWorkspaceModuleOrder((current) => {
      const next = reorderWorkspaceModuleInOrder(current, source, target, position)
      writeStoredWorkspaceModuleOrder(next)
      return next
    })
  }

  function resetWorkspaceModulePreference() {
    setWorkspaceModuleOrder(DEFAULT_WORKSPACE_MODULE_ORDER)
    writeStoredWorkspaceModuleOrder(DEFAULT_WORKSPACE_MODULE_ORDER)
  }

  function inspectorModeFor(module: WorkspaceModule): InspectorMode {
    return inspectorModes[module] ?? 'auto'
  }

  function updateInspectorModePreference(module: WorkspaceModule, mode: InspectorMode) {
    setInspectorModes((current) => {
      const next = { ...current, [module]: mode }
      writeStoredInspectorModes(next)
      return next
    })
  }

  return {
    inspectorModeFor,
    moveWorkspaceModulePreference,
    reorderWorkspaceModulePreference,
    recentOpenEntries,
    rememberRecentOpen,
    resolvedThemeMode,
    resetWorkspaceModulePreference,
    toggleThemeMode,
    updateInspectorModePreference,
    updateThemeMode: onThemeModeChange,
    workspaceModuleOrder,
  }
}
