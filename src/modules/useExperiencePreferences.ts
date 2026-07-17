import { useEffect, useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import {
  DEFAULT_WORKSPACE_MODULE_ORDER,
  moveWorkspaceModuleInOrder,
  readRecentOpenEntries,
  readStoredInspectorModes,
  readStoredWorkspaceModuleOrder,
  rememberRecentOpenEntry,
  writeRecentOpenEntries,
  writeStoredInspectorModes,
  writeStoredWorkspaceModuleOrder,
  type RecentOpenEntry,
  type InspectorMode,
  type UserThemeMode,
} from './userExperience'
import type { WorkspaceModule } from './workspaceRegistry'

export type UseExperiencePreferencesOptions = {
  browserAddress: string
  browserMode: boolean
  themeMode: UserThemeMode
  onThemeModeChange: (mode: UserThemeMode) => void
}

function mobileAccessQrSvg(value: string) {
  if (!value.trim()) return ''
  try {
    const qr = qrcode(0, 'M')
    qr.addData(value)
    qr.make()
    return qr.createSvgTag({ scalable: true, margin: 2, cellSize: 4 })
  } catch {
    return ''
  }
}

export function useExperiencePreferences({
  browserAddress,
  browserMode,
  themeMode,
  onThemeModeChange,
}: UseExperiencePreferencesOptions) {
  const [workspaceModuleOrder, setWorkspaceModuleOrder] = useState<WorkspaceModule[]>(readStoredWorkspaceModuleOrder)
  const [recentOpenEntries, setRecentOpenEntries] = useState<RecentOpenEntry[]>(readRecentOpenEntries)
  const [inspectorModes, setInspectorModes] = useState<Partial<Record<WorkspaceModule, InspectorMode>>>(readStoredInspectorModes)
  const browserAccessQrSvg = useMemo(
    () => browserMode ? mobileAccessQrSvg(browserAddress) : '',
    [browserAddress, browserMode],
  )

  useEffect(() => {
    const root = document.documentElement
    if (themeMode === 'system') {
      root.removeAttribute('data-theme')
      return
    }
    root.setAttribute('data-theme', themeMode)
  }, [themeMode])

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
    const nextMode: UserThemeMode = themeMode === 'dark' ? 'light' : themeMode === 'light' ? 'system' : 'dark'
    onThemeModeChange(nextMode)
  }

  function moveWorkspaceModulePreference(module: WorkspaceModule, direction: -1 | 1) {
    setWorkspaceModuleOrder((current) => {
      const next = moveWorkspaceModuleInOrder(current, module, direction)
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
    browserAccessQrSvg,
    inspectorModeFor,
    moveWorkspaceModulePreference,
    recentOpenEntries,
    rememberRecentOpen,
    resetWorkspaceModulePreference,
    toggleThemeMode,
    updateInspectorModePreference,
    updateThemeMode: onThemeModeChange,
    workspaceModuleOrder,
  }
}
