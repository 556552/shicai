import { drawMaterialNodesBackend } from './backendHooks'
import { MATERIAL_LIBRARY_PAGE_SIZE } from './appStateHelpers'
import { isMixedGenerationSource } from './generationSource'
import { displayModeLabel, type MaterialGroupDisplayConfig } from '../displayEngine'
import { parseResultForFullscreen } from '../random'
import { resultDensityLabel, type PreviewImage } from '../resultTypes'
import { uiAction } from '../ui/asyncAction'
import { historySourceName, OUTPUT_FORMATS } from './appSupport'
import type { AppGeneratorRouteProps } from './appGeneratorRoute'
import type { CurrentGenerationCommand, CurrentGenerationCommandContext } from './useCurrentGenerationCommand'
import type { GenerationSourceScope } from './generationSource'
import type {
  AppData,
  DbConfig,
  DisplayConfigIssue,
  GenerationHistory,
  MaterialGroup,
} from './appSupport'
import type { useDisplayFeedbackActions } from './useDisplayFeedbackActions'
import type { useFeedbackSystem } from './useFeedbackSystem'
import type { GenerationResultState } from './useGenerationResultState'
import type { useGenerationPresetActions } from './useGenerationPresetActions'
import type { ResultPresentationActions } from './useResultPresentationActions'
import type { ResultWorkflowActions } from './useResultWorkflowActions'
import type { useRandomGenerationRules } from './useRandomGenerationRules'
import type { useRandomSimulation } from './useRandomSimulation'
import type { GeneratorInspectorProps } from './generatorInspector'

type DisplayActions = Pick<ReturnType<typeof useDisplayFeedbackActions>,
  | 'assessCurrentGeneration'
  | 'copyDisplayItem'
  | 'persistSettings'
  | 'reportDisplayProblem'
  | 'updateDisplayDiagnosticsVisible'
  | 'updateResultDensity'
  | 'updateResultDisplayMode'
>

type OverviewActions = Pick<AppGeneratorRouteProps['overview'],
  | 'onDeleteSmartView'
  | 'onPreviewSmartView'
  | 'onSaveSmartView'
  | 'onScopeChange'
>

type DisplayConfigActions = Pick<NonNullable<GeneratorInspectorProps['displayConfig']>,
  | 'onApplyPreset'
  | 'onSave'
  | 'onUpdateConfig'
>

type SourceInspectorActions = {
  updateCustomGenerationGroup: (groupId: number, selected: boolean) => unknown
  updateGenerationMixedMode: (enabled: boolean) => unknown
}

type RandomInspectorActions = ReturnType<typeof useRandomSimulation> & {
  loadRandomStats: () => void | Promise<void>
}

export type GeneratorViewModelCommon = {
  busy: boolean
  data: AppData | null
  fallbackDbConfig: DbConfig
  generation: GenerationResultState
  rules: ReturnType<typeof useRandomGenerationRules>
  statusOk: boolean
}

export type GeneratorViewModelActions = {
  cancelGeneration: () => void
  display: DisplayActions
  displayConfig: DisplayConfigActions
  generate: () => void | Promise<void>
  generationCommandChanged?: (command: CurrentGenerationCommand | null) => void
  generationCommandContext?: CurrentGenerationCommandContext | null
  prepareHierarchySource?: (scope: Extract<GenerationSourceScope, { kind: 'group' }>) => Promise<boolean>
  hierarchy: NonNullable<AppGeneratorRouteProps['hierarchy']>['onGenerateGroup']
  openDocumentImport: () => void
  openFeedbackCenter: () => void
  openImageViewer: (images: PreviewImage[], index: number) => void
  openMaterialLibrary: (groupId: number) => void | Promise<unknown>
  openMaterialsWorkspace: () => void
  openMemoryCardManager: () => void | Promise<void>
  overview: OverviewActions
  presentation: ResultPresentationActions
  presets: ReturnType<typeof useGenerationPresetActions>
  random: RandomInspectorActions
  result: ResultWorkflowActions
  source: SourceInspectorActions
}

export type GeneratorRouteViewModelInput = {
  active: boolean
  activeAmbientVisual: AppGeneratorRouteProps['result']['visual']
  activeResultDisplayConfig: MaterialGroupDisplayConfig | null
  canGenerateFromCurrentGroup: boolean
  description: string
  fallbackResultItems: string[]
  feedback: ReturnType<typeof useFeedbackSystem>
  groupDisplayConfigs: Map<number, MaterialGroupDisplayConfig>
  selectedGroupId: number | null
}

export type GeneratorInspectorViewModelInput = {
  activeDisplayConfigIssues: DisplayConfigIssue[]
  activeGroupDisplayConfig: MaterialGroupDisplayConfig | null
  canGenerateFromCurrentGroup: boolean
  materialTagOptions: string[]
  randomCandidateSummary: string
  selectedGroup: MaterialGroup | null
}

export type CreateGeneratorViewModelsInput = {
  actions: GeneratorViewModelActions
  common: GeneratorViewModelCommon
  inspector: GeneratorInspectorViewModelInput
  route: GeneratorRouteViewModelInput
}

/**
 * 中文注释：生成页与检查器共享同一份领域状态，并在纯函数中完成展示条件和事件适配。
 * 组件只接收稳定的 props 契约，App 无需重复维护结果展示、随机规则和持久化分支。
 */
export function createGeneratorViewModels({
  actions,
  common,
  inspector,
  route,
}: CreateGeneratorViewModelsInput) {
  const generatorInspectorProps = createGeneratorInspectorViewModel(common, inspector, actions)
  return {
    generatorInspectorProps,
    generatorRouteProps: { ...createGeneratorRouteViewModel(common, route, actions), contentInspector: generatorInspectorProps },
  }
}

export function createGeneratorRouteViewModel(
  common: GeneratorViewModelCommon,
  route: GeneratorRouteViewModelInput,
  actions: GeneratorViewModelActions,
): AppGeneratorRouteProps {
  const { busy, data, fallbackDbConfig, generation, rules, statusOk } = common
  const { core, feedback: generationFeedback, output, source } = generation.generation
  const result = generation.result
  const draft = result.draft
  const scope = source.scope
  const isSmartViewSource = scope?.kind === 'smartView'
  const useMixedGroups = isMixedGenerationSource(scope)
  const smartViewItemCount = isSmartViewSource
    ? source.smartViews.find((view) => view.id === scope.smartViewId)?.itemCount ?? 0
    : 0
  const presentation = actions.presentation.view
  const activeFeedbackLoop = generationFeedback.activeFeedbackLoopId
    ? route.feedback.loops.find((loop) => loop.id === generationFeedback.activeFeedbackLoopId)
    : undefined
  const resultDisplayView = {
    density: draft.resultDensity,
    displayMode: draft.resultDisplayMode,
    displayConfig: route.activeResultDisplayConfig,
    expandedKeys: result.expandedKeys,
    showDiagnostics: result.displayDiagnosticsVisible
      || Boolean(route.activeResultDisplayConfig?.featureFlags?.diagnostics),
    onFeedback: draft.resultSource?.temporary ? undefined : uiAction(actions.display.reportDisplayProblem),
    onCopyDisplay: uiAction((display: Parameters<typeof actions.display.copyDisplayItem>[0]) => actions.display.copyDisplayItem(display, { persist: !draft.resultSource?.temporary })),
    onToggleExpanded: actions.presentation.toggleResultExpanded,
  }
  const libraryMaterialTotalCount = (data?.groups ?? []).reduce(
    (total, group) => total + group.itemCount,
    0,
  )
  const canPersist = statusOk && !busy && Boolean(draft.resultText.trim()) && !draft.resultSource?.temporary
  // 复用已加载的历史摘要，不为首页增加请求；筛选或页序变化也不会误取较旧记录。
  const recent = data?.history.reduce<GenerationHistory | null>((latest, entry) =>
    !latest || entry.createdAt > latest.createdAt || (entry.createdAt === latest.createdAt && entry.id > latest.id)
      ? entry : latest, null)

  return {
    active: route.active,
    onGenerationCommandChange: actions.generationCommandChanged,
    hierarchy: {
      busy, statusOk, groups: data?.groups ?? [], categories: data?.categories ?? [],
      selectedSource: source.hierarchySource, onSourceChange: (next) => { source.setTemporaryItems(null); source.setHierarchySource(next) },
      onPrepareContentScope: actions.prepareHierarchySource,
      initialCategoryId: scope && 'categoryId' in scope ? scope.categoryId : undefined,
      pageSize: MATERIAL_LIBRARY_PAGE_SIZE,
      onDrawNodes: drawMaterialNodesBackend,
      onGenerateGroup: actions.hierarchy,
      onOpenMaterials: (id) => id == null ? actions.openMaterialsWorkspace() : actions.openMaterialLibrary(id),
    },
    recent: recent ? {
      source: historySourceName(recent),
      count: recent.countRequested,
      format: OUTPUT_FORMATS.find((format) => format.value === recent.outputFormat)?.label ?? recent.outputFormat,
    } : null,
    overview: {
      busy,
      categories: data?.categories ?? [],
      dbConfig: data?.dbConfig ?? fallbackDbConfig,
      description: route.description,
      disabled: source.temporaryItems !== null ? busy || !source.temporaryItems.length : !statusOk || busy || rules.randomPoolRisk.errors.length > 0 || (
        isSmartViewSource
          ? smartViewItemCount === 0
          : useMixedGroups
            ? rules.activeMixedGroupIds.length === 0
            : !route.canGenerateFromCurrentGroup
      ),
      groups: data?.groups ?? [],
      pinnedCategoryIds: data?.settings.pinnedMaterialCategoryIds ?? [],
      pinnedGroupIds: data?.settings.pinnedMaterialGroupIds ?? [],
      groupOrderIds: data?.settings.materialGroupOrderIds ?? [],
      scope,
      selectedGroupId: route.selectedGroupId,
      smartViews: source.smartViews,
      statusOk,
      basics: {
        generationCount: core.count,
        outputFormat: output.format,
        outputTemplate: output.template,
        onGenerationCountChange: core.setCount,
        onOutputFormatChange: (value) => {
          output.setFormat(value)
          void actions.display.persistSettings({ defaultOutputFormat: value })
        },
        onOutputTemplateChange: output.setTemplate,
      },
      options: {
        allowRepeat: core.allowRepeat,
        includeIndex: core.includeIndex,
        onAllowRepeatChange: (value) => {
          core.setAllowRepeat(value)
          void actions.display.persistSettings({ defaultAllowRepeat: value })
        },
        onIncludeIndexChange: (value) => {
          core.setIncludeIndex(value)
          void actions.display.persistSettings({ includeIndex: value })
        },
      },
      ...actions.overview,
      temporary: {
        items: source.temporaryItems,
        // 切换为临时来源前停止旧抽取，迟到的素材库响应不能覆盖本次工作台。
        onApply: (items) => { actions.cancelGeneration(); source.setHierarchySource(null); source.setTemporaryItems(items) },
        onClear: () => source.setTemporaryItems(null),
      },
      onScopeChange: async (next) => { const applied = await actions.overview.onScopeChange(next); if (applied !== false) source.setTemporaryItems(null); return applied },
      onGenerate: uiAction(actions.generate),
      onImportDocument: actions.openDocumentImport,
    },
    // 意图按需展开；收起只改变可见性，保留已填写的目标和意图。
    intent: source.temporaryItems === null && route.feedback.settings.enabled && generationFeedback.intentVisible ? {
      goal: generationFeedback.goal,
      intent: generationFeedback.intent,
      onGoalChange: generationFeedback.setGoal,
      onIntentChange: generationFeedback.setIntent,
      onClose: () => generationFeedback.setIntentVisible(false),
    } : null,
    progress: core.progress ? {
      cancelDisabled: core.progress.cancelRequested === true,
      current: core.progress.current,
      detail: core.progress.detail,
      label: core.progress.label,
      onCancel: actions.cancelGeneration,
      total: core.progress.total,
    } : null,
    result: {
      createLibraryDialog: actions.result.createLibraryDialog ? { ...actions.result.createLibraryDialog, busy, disabled: !statusOk } : null,
      sourceSnapshot: draft.resultSource,
      error: core.error ? { message: core.error, busy: busy || source.temporaryItems === null && !statusOk, onRetry: uiAction(actions.generate) } : null,
      visual: route.activeAmbientVisual,
      displayMode: draft.resultDisplayMode,
      text: draft.resultText,
      count: draft.resultCount,
      sourceLabel: draft.resultSource?.label ?? null,
      actions: draft.resultText ? {
        canPersist,
        canEdit: !draft.resultSource?.temporary,
        onCopy: () => actions.result.copyGeneratedResult(undefined, undefined, { notify: false }),
        onCreateLibrary: actions.result.createMaterialLibraryFromResult,
        onEdit: () => { if (!draft.resultSource?.temporary) draft.setResultEditMode(true) },
        onExport: () => actions.result.exportResult(undefined, 'text', { notify: false }),
        onExportCsv: () => actions.result.exportCsvResult({ notify: false }),
        onFullscreen: uiAction(actions.presentation.openResultFullscreen),
        onManageMemory: actions.openMemoryCardManager,
        onSave: (options) => actions.result.saveCurrentResultSet({ ...options, notify: false }),
        onShare: actions.result.shareGeneratedResult,
      } : null,
      feedback: !draft.resultSource?.temporary && draft.resultText && generationFeedback.activeFeedbackLoopId && !core.progress ? {
        assessment: activeFeedbackLoop?.assessment,
        enabled: route.feedback.settings.enabled && route.feedback.settings.promptAfterGeneration,
        onAssess: actions.display.assessCurrentGeneration,
        onCreateLibrary: actions.result.createMaterialLibraryFromResult,
        onManageMemory: actions.openMemoryCardManager,
        onOpenCenter: actions.openFeedbackCenter,
        onRegenerate: actions.generate,
      } : null,
      editor: !draft.resultSource?.temporary && draft.resultText && draft.resultEditMode ? {
        name: draft.resultSetName,
        saveDisabled: !canPersist,
        createLibraryDisabled: !canPersist,
        onNameChange: draft.setResultSetName,
        onFinish: () => draft.setResultEditMode(false),
        onSave: actions.result.saveCurrentResultSet,
        onCreateLibrary: actions.result.createMaterialLibraryFromResult,
        draft: {
          busy,
          editMode: draft.resultEditMode,
          resultText: draft.resultText,
          rows: draft.resultRows,
          statusOk,
          onEditRowValue: actions.result.editResultRowValue,
          onRefillUnlocked: uiAction(actions.result.refillUnlockedResults),
          onRerollRow: actions.result.rerollResultRow,
          onResultTextChange: (nextText) => {
            draft.setResultText(nextText)
            draft.setResultCount(
              draft.resultRows.length
                || parseResultForFullscreen(
                  nextText,
                  draft.resultDisplayFormat,
                  draft.resultDisplayIncludeIndex,
                ).length,
            )
          },
          onSetAllRowLocks: actions.result.setAllResultRowLocks,
          onToggleRowLock: actions.result.toggleResultRowLock,
        },
      } : null,
      loadMore: {
        hiddenCount: presentation.hiddenResultCount,
        pageSize: presentation.resultPageSize,
        onLoad: actions.presentation.loadMoreResults,
      },
      presentation: presentation.hasStructuredResult && draft.resultMediaPayload ? {
        kind: 'structured',
        grid: {
          ...resultDisplayView,
          payload: draft.resultMediaPayload,
          assets: draft.resultMediaAssets,
          visibleLimit: draft.resultMediaVisibleLimit,
          displayConfigs: route.groupDisplayConfigs,
          onOpenImage: actions.openImageViewer,
        },
      } : {
        kind: 'text',
        text: {
          libraryEmpty: source.temporaryItems === null && libraryMaterialTotalCount === 0,
          currentGroupEmpty: source.temporaryItems === null && !useMixedGroups && !route.canGenerateFromCurrentGroup,
          preview: {
            ...resultDisplayView,
            items: route.fallbackResultItems,
            visibleLimit: draft.resultMediaVisibleLimit,
          },
          emptyGuide: source.temporaryItems === null && !useMixedGroups && !route.canGenerateFromCurrentGroup ? {
            busy,
            libraryEmpty: libraryMaterialTotalCount === 0,
            selectedGroupId: route.selectedGroupId,
            statusOk,
            onImportDocument: actions.openDocumentImport,
            onLoadSampleMaterials: actions.result.loadSampleMaterials,
            onOpenMaterialLibrary: actions.openMaterialLibrary,
            onOpenMaterialsWorkspace: actions.openMaterialsWorkspace,
          } : null,
        },
      },
    },
  }
}

export function createGeneratorInspectorViewModel(
  common: GeneratorViewModelCommon,
  inspector: GeneratorInspectorViewModelInput,
  actions: GeneratorViewModelActions,
): GeneratorInspectorProps {
  const { busy, data, generation, rules, statusOk } = common
  const { core, feedback: generationFeedback, output, preset, source } = generation.generation
  const { advanced, diagnostics, exclusion, policy } = generation.random
  const result = generation.result
  const draft = result.draft
  const scope = source.scope
  const useMixedGroups = isMixedGenerationSource(scope)
  const useCustomGroups = scope?.kind === 'custom'
  const selectedPreset = data?.presets.find((item) => item.id === preset.selectedId) ?? null

  return {
    temporarySource: source.temporaryItems !== null,
    nodeGeneration: actions.generationCommandContext && actions.generationCommandContext.target !== 'content'
      ? { summary: actions.generationCommandContext.summary } : undefined,
    feedbackIntent: {
      visible: generationFeedback.intentVisible,
      onVisibleChange: generationFeedback.setIntentVisible,
    },
    result: {
      count: draft.resultCount,
      densityLabel: resultDensityLabel(draft.resultDensity),
      displayLabel: displayModeLabel(draft.resultDisplayMode),
      sourceLabel: draft.resultSource?.label ?? '当前生成',
      text: draft.resultText,
      onCopy: uiAction(() => actions.result.copyGeneratedResult()),
      onExport: uiAction(() => actions.result.exportResult()),
      onFullscreen: uiAction(actions.presentation.openResultFullscreen),
    },
    pool: {
      availableCount: rules.randomPoolRisk.availableCount,
      uniqueCount: rules.randomPoolRisk.uniqueCount,
      quotaSummary: rules.randomQuotaSummary,
      warnings: rules.randomPoolRisk.warnings,
      errors: rules.randomPoolRisk.errors,
    },
    display: {
      density: draft.resultDensity,
      diagnosticsVisible: result.displayDiagnosticsVisible,
      mode: draft.resultDisplayMode,
      onDensityChange: actions.display.updateResultDensity,
      onDiagnosticsVisibleChange: actions.display.updateDisplayDiagnosticsVisible,
      onModeChange: actions.display.updateResultDisplayMode,
    },
    preset: {
      presets: data?.presets ?? [],
      selectedPresetId: preset.selectedId,
      selectedPreset,
      presetName: preset.name,
      statusOk,
      busy,
      // 来源模块可能加载失败；让 UI 动作层接住完整预设恢复链路的拒绝。
      onPresetSelect: uiAction((presetId) => {
        const nextPreset = data?.presets.find((item) => item.id === presetId)
        if (nextPreset) return actions.presets.applyPreset(nextPreset)
        preset.setSelectedId(null)
      }),
      onPresetNameChange: preset.setName,
      onSavePreset: actions.presets.savePreset,
      onDeletePreset: actions.presets.requestDeletePreset,
    },
    basics: {
      generationCount: core.count,
      outputFormat: output.format,
      outputTemplate: output.template,
      onGenerationCountChange: core.setCount,
      onOutputFormatChange: (value) => {
        output.setFormat(value)
        void actions.display.persistSettings({ defaultOutputFormat: value })
      },
      onOutputTemplateChange: output.setTemplate,
    },
    options: {
      allowRepeat: core.allowRepeat,
      includeIndex: core.includeIndex,
      onAllowRepeatChange: (value) => {
        core.setAllowRepeat(value)
        void actions.display.persistSettings({ defaultAllowRepeat: value })
      },
      onIncludeIndexChange: (value) => {
        core.setIncludeIndex(value)
        void actions.display.persistSettings({ includeIndex: value })
      },
    },
    rule: {
      randomSeed: policy.seed,
      randomWeightMode: policy.weightMode,
      useMixedGroups: useCustomGroups,
      tagOptions: inspector.materialTagOptions,
      randomTagFilter: advanced.randomTagFilter,
      randomTypeFilter: advanced.randomTypeFilter,
      randomTagQuotaText: advanced.randomTagQuotaText,
      randomTypeQuotaText: advanced.randomTypeQuotaText,
      randomCustomFieldFilterText: advanced.randomCustomFieldFilterText,
      randomCustomFieldQuotaText: advanced.randomCustomFieldQuotaText,
      recentHistoryExcludeCount: advanced.recentHistoryExcludeCount,
      excludePreviousResult: exclusion.excludePreviousResult,
      randomExcludeScope: exclusion.scope,
      randomFairnessMode: policy.fairnessMode,
      randomCooldownRounds: policy.cooldownRounds,
      randomRecentPenalty: policy.recentPenalty,
      randomPityAfterMisses: policy.pityAfterMisses,
      randomLongMissedBoost: policy.longMissedBoost,
      randomMaxBoost: policy.maxBoost,
      candidateText: `当前候选 ${inspector.randomCandidateSummary}；固定种子可复现同一规则下的生成结果。`,
      onRandomSeedChange: policy.setSeed,
      onRandomWeightModeChange: policy.setWeightMode,
      onRandomTagFilterChange: advanced.setRandomTagFilter,
      onRandomTypeFilterChange: advanced.setRandomTypeFilter,
      onRandomTagQuotaTextChange: advanced.setRandomTagQuotaText,
      onRandomTypeQuotaTextChange: advanced.setRandomTypeQuotaText,
      onRandomCustomFieldFilterTextChange: advanced.setRandomCustomFieldFilterText,
      onRandomCustomFieldQuotaTextChange: advanced.setRandomCustomFieldQuotaText,
      onRecentHistoryExcludeCountChange: advanced.setRecentHistoryExcludeCount,
      onExcludePreviousResultChange: exclusion.setExcludePreviousResult,
      onRandomExcludeScopeChange: exclusion.setScope,
      onRandomFairnessModeChange: policy.setFairnessMode,
      onRandomCooldownRoundsChange: policy.setCooldownRounds,
      onRandomRecentPenaltyChange: policy.setRecentPenalty,
      onRandomPityAfterMissesChange: policy.setPityAfterMisses,
      onRandomLongMissedBoostChange: policy.setLongMissedBoost,
      onRandomMaxBoostChange: policy.setMaxBoost,
    },
    displayConfig: inspector.selectedGroup && inspector.activeGroupDisplayConfig ? {
      groupName: inspector.selectedGroup.name,
      config: inspector.activeGroupDisplayConfig,
      feedback: inspector.selectedGroup.displayFeedback ?? null,
      issues: inspector.activeDisplayConfigIssues,
      statusOk,
      busy,
      ...actions.displayConfig,
    } : undefined,
    mixedGroups: {
      groups: data?.groups ?? [],
      useMixedGroups: useCustomGroups,
      selectedMixedGroupIds: rules.effectiveSelectedMixedGroupIds,
      groupRatios: source.groupRatios,
      groupQuotas: advanced.groupQuotas,
      onUseMixedGroupsChange: uiAction(actions.source.updateGenerationMixedMode),
      onMixedGroupSelectionChange: uiAction(actions.source.updateCustomGenerationGroup),
      onGroupRatioChange: (groupId, ratio) => source.setGroupRatios((current) => ({
        ...current,
        [groupId]: ratio,
      })),
      onGroupQuotaChange: (groupId, count) => advanced.setGroupQuotas((current) => ({
        ...current,
        [groupId]: count,
      })),
    },
    stats: {
      rows: diagnostics.statsRows,
      loading: diagnostics.statsLoading,
      disabled: !statusOk || busy,
      onLoad: actions.random.loadRandomStats,
      onClearCurrent: () => actions.random.requestClearRandomStats('current'),
      onClearAll: () => actions.random.requestClearRandomStats('all'),
      onExport: actions.random.exportRandomStats,
    },
    simulation: {
      rows: diagnostics.simulationRows,
      running: diagnostics.simulationRunning,
      disabled: busy || rules.randomPoolRisk.errors.length > 0 || (
        useMixedGroups
          ? rules.activeMixedGroupIds.length === 0
          : !inspector.canGenerateFromCurrentGroup
      ),
      onRun: actions.random.runRandomSimulation,
    },
    fairness: {
      rows: diagnostics.statsRows,
      simulationRows: diagnostics.simulationRows,
      weightMode: rules.generationWeightMode,
      groupRatios: source.groupRatios,
      pityAfterMisses: policy.pityAfterMisses,
    },
  }
}