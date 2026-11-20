import { useEffect, useMemo } from 'react'
import type {
  useGenerationBackend,
  useHistoryBackend,
  useMaterialBackend,
  useRandomSelectionBackend,
  useSmartViewBackend,
} from './backendHooks'
import { errorMessage } from './appSupport'
import type { AppDataController } from './useAppDataController'
import type { AppWorkspaceState } from './useAppWorkspaceState'
import type { useBackgroundLibrary } from './useBackgroundLibrary'
import type { useFeedbackSystem } from './useFeedbackSystem'
import { useRandomGenerationExecution } from './useRandomGenerationExecution'
import { useTemporaryGeneration } from './useTemporaryGeneration'
import { useRandomGenerationRules } from './useRandomGenerationRules'
import { useWorkspaceDerivedView, type WorkspaceDerivedViewOptions } from './useWorkspaceDerivedView'
import { buildGroupAmbientVisual } from './visualIdentity'

type GenerationExecutionOptions = Parameters<typeof useRandomGenerationExecution>[0]

export type AppGenerationCoreControllerOptions = {
  backends: {
    generation: ReturnType<typeof useGenerationBackend>
    history: ReturnType<typeof useHistoryBackend>
    material: ReturnType<typeof useMaterialBackend>
    random: ReturnType<typeof useRandomSelectionBackend>
    smartView: ReturnType<typeof useSmartViewBackend>
  }
  runtime: {
    data: AppDataController
    feedback: ReturnType<typeof useFeedbackSystem>
    requestConfirm: GenerationExecutionOptions['requestConfirm']
    setNotice: (message: string) => void
    updateActiveWorkspaceModule: GenerationExecutionOptions['updateActiveWorkspaceModule']
  }
  refs: GenerationExecutionOptions['refs']
  state: {
    recentOpenEntries: WorkspaceDerivedViewOptions['recentOpenEntries']
    resultAmbientVisual: ReturnType<typeof useBackgroundLibrary>['resultAmbientVisual']
    workspace: AppWorkspaceState['domains']
  }
}

/** 生成规则、候选池、执行器与工作区派生数据的底层边界。 */
export function useAppGenerationCoreController({
  backends,
  runtime,
  refs,
  state,
}: AppGenerationCoreControllerOptions) {
  const workspace = state.workspace
  const core = workspace.core
  const material = workspace.queries.material.view
  const generationState = workspace.generation
  const generation = generationState.generation
  const random = generationState.random
  const result = generationState.result
  const draft = result.draft
  const source = generation.source
  const advanced = random.advanced
  const exclusion = random.exclusion
  const policy = random.policy
  const recent = random.recent

  const rules = useRandomGenerationRules({
    allowRepeat: generation.core.allowRepeat,
    data: core.data,
    enabledItems: material.enabledItems,
    excludePreviousResult: exclusion.excludePreviousResult,
    generationCount: generation.core.count,
    generationSourceScope: source.scope,
    groupQuotas: advanced.groupQuotas,
    groupRatios: source.groupRatios,
    lastGeneratedItemIds: recent.itemIds,
    lastGeneratedUniqueKeys: recent.uniqueKeys,
    randomCooldownRounds: policy.cooldownRounds,
    randomCustomFieldFilterText: advanced.randomCustomFieldFilterText,
    randomCustomFieldQuotaText: advanced.randomCustomFieldQuotaText,
    randomExcludeScope: exclusion.scope,
    randomFairnessMode: policy.fairnessMode,
    randomLongMissedBoost: policy.longMissedBoost,
    randomMaxBoost: policy.maxBoost,
    randomPityAfterMisses: policy.pityAfterMisses,
    randomRecentPenalty: policy.recentPenalty,
    randomTagFilter: advanced.randomTagFilter,
    randomTagQuotaText: advanced.randomTagQuotaText,
    randomTypeFilter: advanced.randomTypeFilter,
    randomTypeQuotaText: advanced.randomTypeQuotaText,
    randomWeightMode: policy.weightMode,
    recentHistoryExcludeCount: advanced.recentHistoryExcludeCount,
    selectedGroupFieldSchema: material.selectedGroup?.fieldSchema,
    selectedMixedGroupIds: source.selectedMixedGroupIds,
    smartViews: source.smartViews,
  })

  const view = useWorkspaceDerivedView({
    complex: {
      editorText: workspace.material.editor.complexEditorText,
      text: workspace.material.composer.complexText,
    },
    data: core.data,
    generation: {
      activeMixedGroupIds: rules.activeMixedGroupIds,
      availableUniqueValueCount: rules.availableUniqueValueCount,
      includeIndex: draft.resultDisplayIncludeIndex,
      outputFormat: draft.resultDisplayFormat,
      resultText: draft.resultText,
      resultCount: draft.resultCount,
      scope: source.scope,
      smartViews: source.smartViews,
    },
    materials: {
      currentItemCount: material.currentItems.length,
      enabledItems: material.enabledItems,
      filteredItemCount: material.filteredItems.length,
      selectedGroup: material.selectedGroup,
    },
    recentOpenEntries: state.recentOpenEntries,
  })

  const selectedPreset = useMemo(
    () => core.data?.presets.find((preset) => preset.id === generation.preset.selectedId) ?? null,
    [core.data?.presets, generation.preset.selectedId],
  )

  const savedExecution = useRandomGenerationExecution({
    applyData: runtime.data.applyData,
    backend: {
      generateServerRandomSelection: backends.random.generateServerRandomSelection,
      getMaterialDetail: backends.material.getMaterialDetail,
      loadHistoryDetail: backends.history.loadHistoryDetail,
      saveGenerationHistory: backends.generation.saveGenerationHistory,
    },
    feedback: runtime.feedback,
    refs,
    requestConfirm: runtime.requestConfirm,
    runAction: runtime.data.runAction,
    setters: {
      applySavedResultMedia: draft.applySavedResultMedia,
      setActiveFeedbackLoopId: generation.feedback.setActiveFeedbackLoopId,
      setExpandedResultKeys: result.setExpandedKeys,
      setGenerationError: generation.core.setError,
      setGenerationProgress: generation.core.setProgress,
      setLastGeneratedItemIds: recent.setItemIds,
      setLastGeneratedUniqueKeys: recent.setUniqueKeys,
      setNotice: runtime.setNotice,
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
    state: {
      activeMixedGroupIds: rules.activeMixedGroupIds,
      allowRepeat: generation.core.allowRepeat,
      data: core.data,
      enabledItems: material.enabledItems,
      excludePreviousResult: exclusion.excludePreviousResult,
      generationCount: generation.core.count,
      generationGoal: generation.feedback.goal,
      generationIntent: generation.feedback.intent,
      generationSourceLabel: view.generationSourceLabel,
      generationSourceScope: source.scope,
      generationWeightMode: rules.generationWeightMode,
      groupQuotas: advanced.groupQuotas,
      groupRatios: source.groupRatios,
      includeIndex: generation.core.includeIndex,
      lastGeneratedItemIds: recent.itemIds,
      lastGeneratedUniqueKeys: recent.uniqueKeys,
      outputFormat: generation.output.format,
      outputTemplate: generation.output.template,
      randomBaseFilters: rules.randomBaseFilters,
      randomCustomFieldFilterText: advanced.randomCustomFieldFilterText,
      randomCustomFieldQuotaText: advanced.randomCustomFieldQuotaText,
      randomExcludeScope: exclusion.scope,
      randomFairnessMode: policy.fairnessMode,
      randomFairnessRule: rules.randomFairnessRule,
      randomPoolRisk: rules.randomPoolRisk,
      randomQuotaRules: rules.randomQuotaRules,
      randomSeed: policy.seed,
      randomTagFilter: advanced.randomTagFilter,
      randomTagQuotaText: advanced.randomTagQuotaText,
      randomTypeFilter: advanced.randomTypeFilter,
      randomTypeQuotaText: advanced.randomTypeQuotaText,
      randomWeightMode: policy.weightMode,
      recentHistoryExcludeCount: advanced.recentHistoryExcludeCount,
      resultDisplayFormat: draft.resultDisplayFormat,
      resultDisplayIncludeIndex: draft.resultDisplayIncludeIndex,
      resultRuleSnapshot: draft.resultRuleSnapshot,
      selectedGroupId: core.selectedGroupId,
      smartViews: source.smartViews,
    },
    updateActiveWorkspaceModule: runtime.updateActiveWorkspaceModule,
  })

  const temporary = useTemporaryGeneration({ state: generationState, active: core.activeWorkspaceModule === 'generator', execution: savedExecution })
  const execution = source.temporaryItems === null ? savedExecution : {
    ...savedExecution, generate: temporary.generate, generateWithOutcome: temporary.generateWithOutcome,
  }

  const smartViewGroupKey = core.data?.groups.map((group) => group.id).join(',') ?? ''
  const setSmartViews = source.setSmartViews
  const setNotice = runtime.setNotice
  useEffect(() => {
    if (!view.statusOk) return
    let cancelled = false
    backends.smartView.listSmartViews()
      .then((smartViews) => {
        if (!cancelled) setSmartViews(smartViews)
      })
      .catch((error) => {
        if (!cancelled) setNotice(errorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [backends.smartView, setNotice, setSmartViews, smartViewGroupKey, view.statusOk])

  const groupAmbientVisual = useMemo(
    () => buildGroupAmbientVisual(material.selectedGroup, {
      itemCount: view.materialTotalCount,
      enabledCount: view.selectedGroupEnabledCount,
    }),
    [material.selectedGroup, view.materialTotalCount, view.selectedGroupEnabledCount],
  )
  const activeAmbientVisual = draft.resultText ? state.resultAmbientVisual : groupAmbientVisual

  return {
    activeAmbientVisual,
    execution,
    rules: source.temporaryItems === null ? rules : { ...rules,
      availableUniqueValueCount: source.temporaryItems.length,
      randomPoolRisk: { ...rules.randomPoolRisk, availableCount: source.temporaryItems.length, uniqueCount: source.temporaryItems.length, errors: [], warnings: [] },
    },
    selectedPreset,
    temporary,
    view: source.temporaryItems === null ? view : { ...view,
      canGenerateFromCurrentGroup: source.temporaryItems.length > 0,
      generationSourceLabel: '临时素材', randomCandidateSummary: `${source.temporaryItems.length} 条临时素材 · 不保存历史`,
    },
  }
}

export type AppGenerationCoreController = ReturnType<typeof useAppGenerationCoreController>