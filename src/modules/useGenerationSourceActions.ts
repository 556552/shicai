import type { Dispatch, SetStateAction } from 'react'
import type {
  AppData,
  AppSettings,
  ImportTaskSession,
  MaterialGroup,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialWeightFilter,
} from './appSupport'
import { loadGenerationSourceActions } from './appLazyLoaders'
import type { useSmartViewBackend } from './backendHooks'
import type { GenerationSourceScope } from './generationSource'
import type { SmartView, SmartViewDraft, SmartViewPreview } from './smartViews'

type SmartViewBackend = Pick<ReturnType<typeof useSmartViewBackend>,
  'deleteSmartView' | 'previewSmartView' | 'saveSmartView'
>

type GenerationSourceState = {
  activeMixedGroupIds: number[]
  data: AppData | null
  effectiveSelectedMixedGroupIds: ReadonlySet<number>
  generationSourceScope: GenerationSourceScope | null
  materialLibraryGroups: MaterialGroup[]
  selectedGroup: MaterialGroup | null
  selectedGroupId: number | null
}

type GenerationSourceSettings = {
  allowRepeat: boolean
  autoDeduplicate: boolean
  busy: boolean
  includeIndex: boolean
  outputFormat: AppSettings['defaultOutputFormat']
}

type GenerationSourcePersistence = {
  loadDataForGroup: (groupId: number | null, requireExactGroup?: boolean) => Promise<boolean>
  persistSettings: (partial: Partial<AppSettings>) => Promise<void>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  saveSettingsInOrder: (settings: AppSettings) => Promise<unknown>
}

type GenerationSourceSetters = {
  setGenerationSourceScope: Dispatch<SetStateAction<GenerationSourceScope | null>>
  setNotice: (message: string) => void
  setSelectedMixedGroupIds: Dispatch<SetStateAction<Set<number>>>
}

type SmartViewActionsOptions = {
  backend: SmartViewBackend
  items: SmartView[]
  setItems: Dispatch<SetStateAction<SmartView[]>>
}

type ImportTargetActionsOptions = {
  openMaterialLibrary: (groupId: number) => Promise<boolean>
  setImportTaskSearch: Dispatch<SetStateAction<string>>
  setImportTasksSheetOpen: Dispatch<SetStateAction<boolean>>
  setMaterialSearchImmediate: (value: string) => void
  setMaterialStatusFilter: (value: MaterialStatusFilter) => void
  setMaterialTypeFilter: (value: MaterialTypeFilter) => void
  setMaterialWeightFilter: (value: MaterialWeightFilter) => void
}

export type UseGenerationSourceActionsOptions = {
  importTarget: ImportTargetActionsOptions
  persistence: GenerationSourcePersistence
  settings: GenerationSourceSettings
  setters: GenerationSourceSetters
  smartViews: SmartViewActionsOptions
  state: GenerationSourceState
}

/** 统一生成来源、智能集合和导入目标库切换，确保来源状态与持久化顺序一致。 */
export function useGenerationSourceActions({
  importTarget,
  persistence,
  settings,
  setters,
  smartViews,
  state,
}: UseGenerationSourceActionsOptions) {
  const {
    openMaterialLibrary,
    setImportTaskSearch,
    setImportTasksSheetOpen,
    setMaterialSearchImmediate,
    setMaterialStatusFilter,
    setMaterialTypeFilter,
    setMaterialWeightFilter,
  } = importTarget
  const { loadDataForGroup, persistSettings, runAction, saveSettingsInOrder } = persistence
  const { allowRepeat, autoDeduplicate, busy, includeIndex, outputFormat } = settings
  const { setGenerationSourceScope, setNotice, setSelectedMixedGroupIds } = setters
  const { backend: smartViewBackend, items: smartViewItems, setItems: setSmartViews } = smartViews
  const {
    activeMixedGroupIds,
    data,
    effectiveSelectedMixedGroupIds,
    generationSourceScope,
    materialLibraryGroups,
    selectedGroup,
    selectedGroupId,
  } = state

  async function selectGroup(groupId: number) {
    if (groupId === selectedGroupId) return true
    if (!data?.status.ok || busy) return false
    return runAction(async () => {
      const nextSettings: AppSettings = {
        ...data.settings,
        autoDeduplicate,
        defaultAllowRepeat: allowRepeat,
        defaultOutputFormat: outputFormat,
        includeIndex,
        defaultGroupId: groupId,
      }
      await saveSettingsInOrder(nextSettings)
      // 中文注释：save_app_settings 已走 invalidation，响应没有 AppData。
      // 只改 defaultGroupId 不会切换当前视图，弹层会一直停在默认登录库。
      const loaded = await loadDataForGroup(groupId, true)
      if (!loaded) throw new Error('无法打开该素材库')
    })
  }

  async function changeGenerationSource(nextScope: GenerationSourceScope) {
    const { commitGenerationSource } = await loadGenerationSourceActions()
    return commitGenerationSource(nextScope, {
      groups: materialLibraryGroups,
      categories: data?.categories ?? [],
      selectedGroupId,
      selectGroup,
      onInvalid: () => setNotice('当前没有可用的生成范围'),
      update: (scope) => {
        setGenerationSourceScope(scope)
        if (scope.kind === 'custom') setSelectedMixedGroupIds(new Set(scope.groupIds))
      },
      persist: (scope) => void persistSettings({
        generationSourceScope: scope,
        ...(scope.kind === 'group' ? { defaultGroupId: scope.groupId } : {}),
      }),
    })
  }

  async function saveSmartView(draft: SmartViewDraft) {
    const saved = await smartViewBackend.saveSmartView(draft)
    setSmartViews((current) => [saved, ...current.filter((view) => view.id !== saved.id)])
    setNotice(`智能集合“${saved.name}”已保存，当前匹配 ${saved.itemCount} 条素材`)
    return saved
  }

  async function previewSmartView(draft: SmartViewDraft): Promise<SmartViewPreview> {
    return smartViewBackend.previewSmartView(draft.rule)
  }

  async function deleteSmartView(id: number) {
    const deleted = smartViewItems.find((view) => view.id === id)
    const result = await smartViewBackend.deleteSmartView(id)
    setSmartViews((current) => current.filter((view) => view.id !== id))
    if (generationSourceScope?.kind === 'smartView' && generationSourceScope.smartViewId === id) {
      const fallback = selectedGroup
        ? { kind: 'group' as const, categoryId: selectedGroup.categoryId ?? null, groupId: selectedGroup.id }
        : null
      setGenerationSourceScope(fallback)
      if (fallback) void persistSettings({ generationSourceScope: fallback })
    }
    setNotice(deleted ? `已删除智能集合“${deleted.name}”` : result.message)
  }

  async function updateGenerationMixedMode(enabled: boolean) {
    const { generationMixedScope } = await loadGenerationSourceActions()
    const scope = generationMixedScope(enabled, generationSourceScope, activeMixedGroupIds, selectedGroup)
    if (!scope) {
      setNotice('请先选择一个素材库')
      return
    }
    void changeGenerationSource(scope)
  }

  function setSingleGenerationGroup(groupId: number, shouldPersist = true) {
    const scope: GenerationSourceScope = {
      kind: 'group',
      groupId,
      categoryId: data?.groups.find((group) => group.id === groupId)?.categoryId ?? null,
    }
    setSelectedMixedGroupIds(new Set([groupId]))
    setGenerationSourceScope(scope)
    if (shouldPersist) void persistSettings({ generationSourceScope: scope, defaultGroupId: groupId })
  }

  function setTemplateGenerationSource(
    mixed: boolean,
    groupIds: number[],
    targetGroupId?: number,
    shouldPersist = true,
  ) {
    if (!mixed) {
      const groupId = targetGroupId ?? selectedGroupId
      if (groupId) setSingleGenerationGroup(groupId, shouldPersist)
      return
    }
    const scope: GenerationSourceScope = {
      kind: 'custom',
      groupIds: [...new Set(groupIds.filter((groupId) => groupId > 0))],
    }
    setSelectedMixedGroupIds(new Set(scope.groupIds))
    setGenerationSourceScope(scope)
    if (shouldPersist) void persistSettings({ generationSourceScope: scope })
  }

  async function updateCustomGenerationGroup(groupId: number, selected: boolean) {
    const { toggleGenerationSourceGroup } = await loadGenerationSourceActions()
    const scope = toggleGenerationSourceGroup(
      generationSourceScope,
      effectiveSelectedMixedGroupIds,
      groupId,
      selected,
    )
    setSelectedMixedGroupIds(new Set(scope.groupIds))
    setGenerationSourceScope(scope)
    void persistSettings({ generationSourceScope: scope })
  }

  async function openImportTargetGroup(session: ImportTaskSession) {
    const groupId = session.targetGroupId
    if (!groupId) {
      setNotice('这个导入任务没有记录目标素材库，请打开报告查看详情')
      return
    }
    setImportTasksSheetOpen(false)
    setImportTaskSearch('')
    setMaterialSearchImmediate('')
    setMaterialStatusFilter('all')
    setMaterialTypeFilter('all')
    setMaterialWeightFilter('all')
    const opened = await openMaterialLibrary(groupId)
    if (!opened) return
    setNotice(`已打开${session.targetGroupName ?? `素材库 ${groupId}`}，可查看本次导入的 ${session.savedCount} 条素材`)
  }

  return {
    changeGenerationSource,
    deleteSmartView,
    openImportTargetGroup,
    previewSmartView,
    saveSmartView,
    selectGroup,
    setSingleGenerationGroup,
    setTemplateGenerationSource,
    updateCustomGenerationGroup,
    updateGenerationMixedMode,
  }
}
