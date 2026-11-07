import { useGenerationHierarchyActions } from './useGenerationHierarchyActions'
import { isMixedGenerationSource } from './generationSource'
import type { Dispatch, SetStateAction } from 'react'
import type {
  useFileBackend,
  useGenerationBackend,
  useHistoryBackend,
  useMaterialBackend,
  useMemoryBackend,
  useRandomSelectionBackend,
  useSmartViewBackend,
} from './backendHooks'
import { copyTextWithTemporaryTextarea } from './appSupport'
import type { AppDataController } from './useAppDataController'
import {
  useAppGenerationCoreController,
  type AppGenerationCoreControllerOptions,
} from './useAppGenerationCoreController'
import type { AppMaterialDomainController } from './useAppMaterialDomainController'
import type { AppSystemFacade } from './useAppSystemFacade'
import type { AppWorkspaceState } from './useAppWorkspaceState'
import type { useBackgroundLibrary } from './useBackgroundLibrary'
import type { useFeedbackSystem } from './useFeedbackSystem'
import { useGenerationPresetActions } from './useGenerationPresetActions'
import {
  useGenerationSourceActions,
  type UseGenerationSourceActionsOptions,
} from './useGenerationSourceActions'
import { useHistoryActions } from './useHistoryActions'
import { useLatestHistoryResultSync } from './useLatestHistoryResultSync'
import { useMemoryActions } from './useMemoryActions'
import { useRandomSimulation } from './useRandomSimulation'
import { useResultPresentationActions } from './useResultPresentationActions'
import { useResultWorkflowActions, type ResultNotificationOptions } from './useResultWorkflowActions'
import type { WorkspaceDerivedViewOptions } from './useWorkspaceDerivedView'
import type { WorkspaceModule } from './workspaceRegistry'

type RandomSimulationOptions = Parameters<typeof useRandomSimulation>[0]

export type AppGenerationDomainControllerOptions = {
  backends: {
    file: ReturnType<typeof useFileBackend>
    generation: ReturnType<typeof useGenerationBackend>
    history: ReturnType<typeof useHistoryBackend>
    material: ReturnType<typeof useMaterialBackend>
    memory: ReturnType<typeof useMemoryBackend>
    random: ReturnType<typeof useRandomSelectionBackend>
    smartView: ReturnType<typeof useSmartViewBackend>
  }
  runtime: {
    applyRandomStats: RandomSimulationOptions['applyRandomStats']
    busy: boolean
    data: AppDataController
    feedback: ReturnType<typeof useFeedbackSystem>
    requestConfirm: AppGenerationCoreControllerOptions['runtime']['requestConfirm']
    setBusy: Dispatch<SetStateAction<boolean>>
    setNotice: Dispatch<SetStateAction<string>>
    updateActiveWorkspaceModule: (module: WorkspaceModule) => void
  }
  navigation: {
    openMaterialLibrary: UseGenerationSourceActionsOptions['importTarget']['openMaterialLibrary']
    openWorkspaceModule: (module: WorkspaceModule) => unknown
  }
  refs: AppGenerationCoreControllerOptions['refs']
  state: {
    recentOpenEntries: WorkspaceDerivedViewOptions['recentOpenEntries']
    resultAmbientVisual: ReturnType<typeof useBackgroundLibrary>['resultAmbientVisual']
    workspace: AppWorkspaceState['domains']
  }
  system: AppSystemFacade
  material: AppMaterialDomainController
}

/**
 * 中文注释：统一编排生成、结果、历史和记忆领域。
 * 工作区导航以事件时回调注入，允许 App 在 controller 之后初始化导航器。
 */
export function useAppGenerationDomainController({
  backends,
  runtime,
  navigation,
  refs,
  state,
  system,
  material,
}: AppGenerationDomainControllerOptions) {
  const workspace = state.workspace
  const coreState = workspace.core
  const queries = workspace.queries
  const overlays = workspace.overlays
  const importsMemory = workspace.importsMemory
  const generationState = workspace.generation
  const generation = generationState.generation
  const random = generationState.random
  const result = generationState.result
  const draft = result.draft
  const source = generation.source
  const diagnostics = random.diagnostics
  const exclusion = random.exclusion
  const policy = random.policy
  const recent = random.recent
  const materialView = queries.material.view
  const historyQuery = queries.history
  const display = system.actions.displayFeedback
  const dataRuntime = runtime.data

  const core = useAppGenerationCoreController({
    backends: {
      generation: backends.generation,
      history: backends.history,
      material: backends.material,
      random: backends.random,
      smartView: backends.smartView,
    },
    runtime: {
      data: dataRuntime,
      feedback: runtime.feedback,
      requestConfirm: runtime.requestConfirm,
      setNotice: runtime.setNotice,
      updateActiveWorkspaceModule: runtime.updateActiveWorkspaceModule,
    },
    refs,
    state: {
      recentOpenEntries: state.recentOpenEntries,
      resultAmbientVisual: state.resultAmbientVisual,
      workspace,
    },
  })

  const presentation = useResultPresentationActions({
    actions: { recordDisplayObservation: display.recordDisplayObservation },
    state: {
      persistObservations: !draft.resultSource?.temporary,
      expandedResultKeys: result.expandedKeys,
      fallbackResultCount: core.view.fallbackResultItems.length,
      resultDensity: draft.resultDensity,
      resultMediaPayload: draft.resultMediaPayload,
      resultMediaVisibleLimit: draft.resultMediaVisibleLimit,
    },
    setters: {
      result: {
        setResultCount: draft.setResultCount,
        setResultDisplayFormat: draft.setResultDisplayFormat,
        setResultDisplayIncludeIndex: draft.setResultDisplayIncludeIndex,
        setResultEditMode: draft.setResultEditMode,
        setResultMediaAssets: draft.setResultMediaAssets,
        setResultMediaPayload: draft.setResultMediaPayload,
        setResultMediaVisibleLimit: draft.setResultMediaVisibleLimit,
        setResultRows: draft.setResultRows,
        setResultRuleSnapshot: draft.setResultRuleSnapshot,
        setResultSetName: draft.setResultSetName,
        setResultSource: draft.setResultSource,
        setResultText: draft.setResultText,
      },
      setActiveGenerationFeedbackLoopId: generation.feedback.setActiveFeedbackLoopId,
      setExpandedResultKeys: result.setExpandedKeys,
      setGenerationError: generation.core.setError,
      setIsResultFullscreen: result.setFullscreen,
      setLastGeneratedItemIds: recent.setItemIds,
      setLastGeneratedUniqueKeys: recent.setUniqueKeys,
      setMaterialDetailExpandedKeys: workspace.material.detail.setMaterialDetailExpandedKeys,
      setNotice: runtime.setNotice,
    },
  })

  const latestHistory = useLatestHistoryResultSync({
    actions: { applyHistoryDetail: presentation.applyHistoryDetail },
    backend: backends.history,
    source: {
      activeGroupId: coreState.data?.activeGroupId,
      clockDriver: coreState.data?.dbConfig.driver,
      hasCurrentResult: source.temporaryItems !== null || draft.resultCount > 0 || Boolean(draft.resultText.trim()),
      history: coreState.data?.history,
      selectedGroupId: coreState.selectedGroupId,
      statusOk: core.view.statusOk,
    },
    setters: {
      result: {
        setResultCount: draft.setResultCount,
        setResultMediaAssets: draft.setResultMediaAssets,
        setResultMediaPayload: draft.setResultMediaPayload,
        setResultMediaVisibleLimit: draft.setResultMediaVisibleLimit,
        setResultSource: draft.setResultSource,
        setResultText: draft.setResultText,
      },
      setActiveGenerationFeedbackLoopId: generation.feedback.setActiveFeedbackLoopId,
    },
  })

  const sourceActions = useGenerationSourceActions({
    state: {
      activeMixedGroupIds: core.rules.activeMixedGroupIds,
      data: coreState.data,
      effectiveSelectedMixedGroupIds: core.rules.effectiveSelectedMixedGroupIds,
      generationSourceScope: source.scope,
      materialLibraryGroups: core.view.materialLibraryGroups,
      selectedGroup: materialView.selectedGroup,
      selectedGroupId: coreState.selectedGroupId,
    },
    persistence: {
      activateGroup: dataRuntime.activateGroup,
      persistSettings: display.persistSettings,
      saveSettingsInOrder: dataRuntime.saveSettingsInOrder,
    },
    setters: {
      setGenerationSourceScope: source.setScope,
      setHierarchySource: source.setHierarchySource,
      setNotice: runtime.setNotice,
      setSelectedMixedGroupIds: source.setSelectedMixedGroupIds,
    },
    smartViews: {
      backend: backends.smartView,
      items: source.smartViews,
      setItems: source.setSmartViews,
    },
    importTarget: {
      openMaterialLibrary: navigation.openMaterialLibrary,
      setImportTaskSearch: importsMemory.imports.setTaskSearch,
      setImportTasksSheetOpen: importsMemory.imports.setTasksSheetOpen,
      setMaterialSearchImmediate: queries.material.search.setImmediate,
      setMaterialStatusFilter: queries.material.setFilters.status,
      setMaterialTypeFilter: queries.material.setFilters.type,
      setMaterialWeightFilter: queries.material.setFilters.weight,
    },
  })

  const hierarchy = useGenerationHierarchyActions({
    groups: coreState.data?.groups ?? [], scope: source.scope,
    changeSource: (scope, onFailure) => sourceActions.changeGenerationSource(scope, onFailure, { preserveHierarchy: true }),
    generate: core.execution.generateWithOutcome,
    openFullscreen: presentation.openResultFullscreen,
  })

  async function copyResult(text = draft.resultText, options?: ResultNotificationOptions) {
    if (!text.trim()) return false
    try {
      await navigator.clipboard.writeText(text)
      if (options?.notify !== false) runtime.setNotice('已复制')
      return true
    } catch {
      const copied = copyTextWithTemporaryTextarea(text)
      if (!copied || options?.notify !== false) runtime.setNotice(copied ? '已复制' : '剪贴板拒绝了复制请求')
      return copied
    }
  }

  const useMixedGroups = isMixedGenerationSource(source.scope)
  const smartViewSourceId = source.scope?.kind === 'smartView' ? source.scope.smartViewId : null
  const smartViewItemCount = smartViewSourceId !== null
    ? source.smartViews.find((view) => view.id === smartViewSourceId)?.itemCount ?? 0
    : 0
  const workflow = useResultWorkflowActions({
    backend: {
      file: backends.file,
      generation: backends.generation,
      history: backends.history,
      material: backends.material,
    },
    generation: {
      allowRepeat: generation.core.allowRepeat,
      count: generation.core.count,
      execution: core.execution,
      outputTemplate: generation.output.template,
      randomBaseFilters: core.rules.randomBaseFilters,
      randomSeed: policy.seed,
      sourceLabel: core.view.generationSourceLabel,
      useMixedGroups,
    },
    library: {
      materialTotalCount: core.view.libraryMaterialTotalCount,
      selectedGroupId: coreState.selectedGroupId,
      selectedGroupName: materialView.selectedGroup?.name,
    },
    result: {
      state: {
        resultCount: draft.resultCount,
        resultDisplayFormat: draft.resultDisplayFormat,
        resultDisplayIncludeIndex: draft.resultDisplayIncludeIndex,
        resultMediaPayload: draft.resultMediaPayload,
        resultRows: draft.resultRows,
        resultRuleSnapshot: draft.resultRuleSnapshot,
        resultSetName: draft.resultSetName,
        resultSource: draft.resultSource,
        resultText: draft.resultText,
      },
      setters: {
        setResultCount: draft.setResultCount,
        setResultMediaAssets: draft.setResultMediaAssets,
        setResultMediaPayload: draft.setResultMediaPayload,
        setResultRows: draft.setResultRows,
        setResultSetName: draft.setResultSetName,
        setResultSource: draft.setResultSource,
        setResultText: draft.setResultText,
      },
    },
    runtime: {
      applyData: dataRuntime.applyData,
      browserMode: dataRuntime.browserMode,
      copyResult,
      runAction: dataRuntime.runAction,
      setNotice: runtime.setNotice,
    },
    sample: {
      busy: runtime.busy,
      canGenerate: source.scope?.kind === 'smartView'
        ? smartViewItemCount > 0
        : useMixedGroups ? core.rules.activeMixedGroupIds.length > 0 : core.view.canGenerateFromCurrentGroup,
      onGenerate: core.execution.generate,
      statusOk: core.view.statusOk,
    },
  })

  const randomSimulation = useRandomSimulation({
    applyRandomStats: runtime.applyRandomStats,
    backend: {
      clearRandomStats: backends.generation.clearRandomStats,
      exportTextFile: backends.file.exportTextFile,
      loadItemsForGroups: backends.material.loadItemsForGroups,
      loadRandomStats: backends.generation.loadRandomStats,
      loadRandomItemStats: backends.generation.loadRandomItemStats,
      loadSmartViewItems: backends.smartView.loadSmartViewItems,
    },
    requestConfirm: runtime.requestConfirm,
    runAction: dataRuntime.runAction,
    setNotice: runtime.setNotice,
    setters: {
      setRandomSimulationRows: diagnostics.setSimulationRows,
      setRandomSimulationRunning: diagnostics.setSimulationRunning,
    },
    state: {
      activeMixedGroupIds: core.rules.activeMixedGroupIds,
      allowRepeat: generation.core.allowRepeat,
      browserMode: dataRuntime.browserMode,
      data: coreState.data,
      enabledItems: materialView.enabledItems,
      excludePreviousResult: exclusion.excludePreviousResult,
      generationSourceScope: source.scope,
      generationWeightMode: core.rules.generationWeightMode,
      groupRatios: source.groupRatios,
      lastGeneratedItemIds: recent.itemIds,
      lastGeneratedUniqueKeys: recent.uniqueKeys,
      randomBaseFilters: core.rules.randomBaseFilters,
      randomQuotaRules: core.rules.randomQuotaRules,
      recentHistoryExcludeCount: random.advanced.recentHistoryExcludeCount,
      randomExcludeScope: exclusion.scope,
      randomFairnessRule: core.rules.randomFairnessRule,
      randomSeed: policy.seed,
      randomSimulationRunning: diagnostics.simulationRunning,
      randomStatsRows: diagnostics.statsRows,
      selectedGroup: materialView.selectedGroup,
      selectedGroupId: coreState.selectedGroupId,
      statusOk: core.view.statusOk,
      useMixedGroups,
    },
  })

  const history = useHistoryActions({
    applyData: dataRuntime.applyData,
    applyHistoryDetail: presentation.applyHistoryDetail,
    autoLoadedHistoryGroupRef: latestHistory.autoLoadedHistoryGroupRef,
    backend: backends.history,
    clearResultMedia: presentation.clearResultMedia,
    copyGeneratedResult: workflow.copyGeneratedResult,
    exportResult: workflow.exportResult,
    exportTextFile: backends.file.exportTextFile,
    offlineEdits: dataRuntime.offlineEdits,
    openHistoryWorkspace: () => { void navigation.openWorkspaceModule('history') },
    patchOfflineHistoryEntry: dataRuntime.patchOfflineHistoryEntry,
    persistSettings: display.persistSettings,
    requestConfirm: runtime.requestConfirm,
    restoreMaterialSectionHistoryRule: material.materialDetailActions.materialSectionRandomActions.restoreHistoryRule,
    runAction: dataRuntime.runAction,
    selectGroup: sourceActions.selectGroup,
    setNotice: runtime.setNotice,
    setters: {
      setGroupQuotas: random.advanced.setGroupQuotas,
      setRandomTagFilter: random.advanced.setRandomTagFilter,
      setRandomTypeFilter: random.advanced.setRandomTypeFilter,
      setRandomTagQuotaText: random.advanced.setRandomTagQuotaText,
      setRandomTypeQuotaText: random.advanced.setRandomTypeQuotaText,
      setRandomCustomFieldFilterText: random.advanced.setRandomCustomFieldFilterText,
      setRandomCustomFieldQuotaText: random.advanced.setRandomCustomFieldQuotaText,
      setRecentHistoryExcludeCount: random.advanced.setRecentHistoryExcludeCount,
      setActiveGenerationFeedbackLoopId: generation.feedback.setActiveFeedbackLoopId,
      setAllowRepeat: generation.core.setAllowRepeat,
      setExcludePreviousResult: exclusion.setExcludePreviousResult,
      setFavoriteHistoryIds: historyQuery.favorites.setIds,
      setFeedbackCenterOpen: overlays.system.setFeedbackCenterOpen,
      setGenerationCount: generation.core.setCount,
      setGenerationSourceScope: (scope) => { source.setTemporaryItems(null); source.setHierarchySource(null); source.setScope(scope) },
      setGroupRatios: source.setGroupRatios,
      setIncludeIndex: generation.core.setIncludeIndex,
      setOutputFormat: generation.output.setFormat,
      setOutputTemplate: generation.output.setTemplate,
      setRandomCooldownRounds: policy.setCooldownRounds,
      setRandomExcludeScope: exclusion.setScope,
      setRandomFairnessMode: policy.setFairnessMode,
      setRandomLongMissedBoost: policy.setLongMissedBoost,
      setRandomMaxBoost: policy.setMaxBoost,
      setRandomPityAfterMisses: policy.setPityAfterMisses,
      setRandomRecentPenalty: policy.setRecentPenalty,
      setRandomSeed: policy.setSeed,
      setRandomWeightMode: policy.setWeightMode,
      setResultSource: draft.setResultSource,
      setSelectedMixedGroupIds: source.setSelectedMixedGroupIds,
    },
    state: {
      browserMode: dataRuntime.browserMode,
      currentItems: materialView.currentItems,
      data: coreState.data,
      favoriteHistoryIds: historyQuery.favorites.ids,
      historyDateFilter: historyQuery.filters.date,
      historyFavoriteOnly: historyQuery.filters.favoriteOnly,
      historyGroupFilter: historyQuery.filters.group,
      historyQueryPayload: historyQuery.payload,
      historySearchTerm: historyQuery.search.value,
      outputTemplate: generation.output.template,
      resultSource: draft.resultSource,
      selectedGroup: materialView.selectedGroup,
      selectedGroupId: coreState.selectedGroupId,
      selectedHistory: historyQuery.view.items,
    },
    updateActiveWorkspaceModule: runtime.updateActiveWorkspaceModule,
  })

  const presets = useGenerationPresetActions({
    applyData: dataRuntime.applyData,
    applySavedGenerationRule: history.applySavedGenerationRule,
    createRuleSnapshot: () => core.execution.randomRuleSnapshot(generation.core.count, useMixedGroups ? null : coreState.selectedGroupId, policy.seed),
    backend: backends.generation,
    changeGenerationSource: async (...args) => { const changed = await sourceActions.changeGenerationSource(...args); if (changed) source.setTemporaryItems(null); return changed },
    persistSettings: display.persistSettings,
    requestConfirm: runtime.requestConfirm,
    runAction: dataRuntime.runAction,
    setNotice: runtime.setNotice,
    setters: {
      setAllowRepeat: generation.core.setAllowRepeat,
      setGenerationCount: generation.core.setCount,
      setIncludeIndex: generation.core.setIncludeIndex,
      setOutputFormat: generation.output.setFormat,
      setOutputTemplate: generation.output.setTemplate,
      setPresetName: generation.preset.setName,
      setSelectedPresetId: generation.preset.setSelectedId,
    },
    state: {
      allowRepeat: generation.core.allowRepeat,
      data: coreState.data,
      generationCount: generation.core.count,
      generationSourceScope: source.scope,
      includeIndex: generation.core.includeIndex,
      materialLibraryGroups: core.view.materialLibraryGroups,
      outputFormat: generation.output.format,
      outputTemplate: generation.output.template,
      presetName: generation.preset.name,
      selectedGroupId: coreState.selectedGroupId,
      selectedPreset: core.selectedPreset,
    },
  })

  const memoryState = importsMemory.memory
  const memory = useMemoryActions({
    applyData: dataRuntime.applyData,
    backend: backends.memory,
    exportTextFile: backends.file.exportTextFile,
    feedback: runtime.feedback,
    persistSettings: display.persistSettings,
    runAction: dataRuntime.runAction,
    setNotice: runtime.setNotice,
    setters: {
      setActiveLearningFeedbackLoopId: memoryState.setActiveFeedbackLoopId,
      setActiveMemoryReview: memoryState.setActiveReview,
      setBusy: runtime.setBusy,
      setMemoryActionNotice: memoryState.setActionNotice,
      setMemoryAnswerVisible: memoryState.setAnswerVisible,
      setMemoryCardManager: memoryState.setCardManager,
      setMemoryConfidence: memoryState.setConfidence,
      setMemoryNoteDraft: memoryState.setNoteDraft,
      setMemoryReviewDetail: memoryState.setReviewDetail,
      setMemoryStudyError: memoryState.setStudyError,
      setMemoryTimeline: memoryState.setTimeline,
      setMemoryTimelineTitle: memoryState.setTimelineTitle,
    },
    state: {
      activeLearningFeedbackLoopId: memoryState.activeFeedbackLoopId,
      activeMemoryReview: memoryState.activeReview,
      browserMode: dataRuntime.browserMode,
      busy: runtime.busy,
      data: coreState.data,
      memoryAnswerVisible: memoryState.answerVisible,
      memoryCardManager: memoryState.cardManager,
      memoryNoteDraft: memoryState.noteDraft,
      resultSource: draft.resultSource,
      selectedGroupId: coreState.selectedGroupId,
    },
  })

  return {
    copyResult,
    core,
    history,
    hierarchy,
    latestHistory,
    memory,
    presets,
    presentation,
    randomSimulation,
    source: sourceActions,
    workflow,
  }
}

export type AppGenerationDomainController = ReturnType<typeof useAppGenerationDomainController>