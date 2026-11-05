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
import { errorMessage } from './appSupport'
import { loadGenerationSourceActions } from './appLazyLoaders'
import type { useSmartViewBackend } from './backendHooks'
import type { GenerationSourceScope } from './generationSource'
import type { MaterialNodeDrawRequest } from './materialHierarchyTypes'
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

type GenerationSourcePersistence = {
  activateGroup: (groupId: number) => void
  persistSettings: (partial: Partial<AppSettings>) => Promise<void>
  saveSettingsInOrder: (partial: Partial<AppSettings>) => Promise<unknown>
}

type GenerationSourceSetters = {
  setHierarchySource: Dispatch<SetStateAction<MaterialNodeDrawRequest['source'] | null>>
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
  setters: GenerationSourceSetters
  smartViews: SmartViewActionsOptions
  state: GenerationSourceState
}

/** 统一生成来源、智能集合和导入目标库切换，确保来源状态与持久化顺序一致。 */
export function useGenerationSourceActions({
  importTarget,
  persistence,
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
  const { activateGroup, persistSettings, saveSettingsInOrder } = persistence
  const { setGenerationSourceScope, setHierarchySource, setNotice, setSelectedMixedGroupIds } = setters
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

  // eslint-disable-next-line @typescript-eslint/require-await -- 导航契约必须始终返回 Promise，调用方据此串行恢复历史与自动化步骤。
  async function selectGroup(groupId: number, options?: { syncGenerationSource?: boolean }) {
    if (!data?.status.ok) return false
    const syncGenerationSource = options?.syncGenerationSource !== false
    // 显式选择当前库也回到内容生成；只浏览素材库时保留节点范围。
    if (syncGenerationSource) setHierarchySource(null)
    const alreadyCurrent = groupId === selectedGroupId
    const alreadySource = generationSourceScope?.kind === 'group' && generationSourceScope.groupId === groupId
    if (alreadyCurrent && alreadySource) return true
    // 中文注释：打开库先切当前视图，设置后台写；弹层不再等整包 AppData。
    if (!alreadyCurrent) activateGroup(groupId)
    // 中文注释：浏览素材库只切当前视图；生成范围只在显式同步时跟着走，避免手机上点开一个库就把工作台来源改掉。
    const followSingleGroup = syncGenerationSource && (!generationSourceScope || generationSourceScope.kind === 'group')
    if (followSingleGroup && !alreadySource) setSingleGenerationGroup(groupId, false)
    void persistSettings({
      defaultGroupId: groupId,
      ...(followSingleGroup
        ? {
            generationSourceScope: {
              kind: 'group' as const,
              groupId,
              categoryId: data.groups.find((group) => group.id === groupId)?.categoryId ?? null,
            },
          }
        : {}),
    })
    return true
  }

  async function changeGenerationSource(nextScope: GenerationSourceScope, onFailure?: (message: string) => void, options?: { preserveHierarchy?: boolean }) {
    const fail = (message: string) => { setNotice(message); onFailure?.(message); return false }
    if (!data?.status.ok) return fail('服务暂不可用，请恢复连接后重试')
    const { commitGenerationSource } = await loadGenerationSourceActions()
    return commitGenerationSource(nextScope, {
      groups: materialLibraryGroups,
      categories: data?.categories ?? [],
      selectedGroupId,
      onInvalid: () => { fail('当前没有可用的生成范围，请重新选择') },
      update: (scope) => {
        if (scope.kind === 'group' && scope.groupId !== selectedGroupId) {
          activateGroup(scope.groupId)
          setSelectedMixedGroupIds(new Set([scope.groupId]))
        }
        setGenerationSourceScope(scope)
        // update 只在范围保存成功后执行；层级内部切换叶子来源不退出当前工作台。
        if (!options?.preserveHierarchy) setHierarchySource(null)
        if (scope.kind === 'custom') setSelectedMixedGroupIds(new Set(scope.groupIds))
      },
      persist: (scope) => saveSettingsInOrder({
        generationSourceScope: scope,
        ...(scope.kind === 'group' ? { defaultGroupId: scope.groupId } : {}),
      }),
    }).catch((error: unknown) => fail(errorMessage(error)))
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
      setHierarchySource(null)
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
    setHierarchySource(null)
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
    setHierarchySource(null)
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
    setHierarchySource(null)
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
