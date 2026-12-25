import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import './styles/apple-system.css'
import { useAppWorkspaceState } from './modules/useAppWorkspaceState'
import { useAppSystemFacade } from './modules/useAppSystemFacade'
import { useAppMaterialDomainController } from './modules/useAppMaterialDomainController'
import { useAppGenerationDomainController } from './modules/useAppGenerationDomainController'
import { useCurrentGenerationCommand, type CurrentGenerationCommandContext } from './modules/useCurrentGenerationCommand'
import {
  useAppFoundationNavigation,
  useAppFoundationResources,
  useAppShellFoundation,
} from './modules/useAppShellFoundation'
import { useAppDataController } from './modules/useAppDataController'
import { createGeneratorViewModels } from './modules/generatorViewModels'
import { createAppMaterialsRoutePresenter } from './modules/appMaterialsRoutePresenter'
import { createLibraryDialogsProps } from './modules/libraryDialogsPresenter'
import { createImportMemoryDialogsProps } from './modules/importMemoryDialogsPresenter'
import { AppWorkspaceView } from './modules/AppWorkspaceView'
import { createAppWorkspaceViewProps } from './modules/appWorkspaceViewPresenter'
import { createWorkspaceInspectorPresenter } from './modules/workspaceInspectorPresenter'
import { useAppCommandCenter, useAppGlobalSearch } from './modules/useAppCommandCenter'
import { useBackgroundLibrary } from './modules/useBackgroundLibrary'
import { useFeedbackSystem } from './modules/useFeedbackSystem'
import { useNoticeState } from './modules/useNoticeState'
import { materialPayloadFromItem } from './modules/appSupport'
import {
  useAccessBackend,
  useAppBackend,
  useConfigTemplateBackend,
  useDisplayBackend,
  useFileBackend,
  useGenerationBackend,
  useHistoryBackend,
  useImportBackend,
  useMaterialBackend,
  useMemoryBackend,
  useOpsBackend,
  useOpenCapabilitiesBackend,
  useQuoteBackend,
  useRandomSelectionBackend,
  useSmartViewBackend,
  useTagBackend,
} from './modules/backendHooks'
import {
  resolveBootThemeMode,
  type UserThemeMode,
} from './modules/userExperience'

import type {
  AppSettings,
  ConfirmAction,
} from './modules/appSupport'
function App() {
  const appWorkspaceState = useAppWorkspaceState()
  const {
    data,
    setData,
    dbConfig,
    setDbConfig,
    selectedGroupId,
    setSelectedGroupId,
    workspaceQueries,
    reloadMaterials,
    selectedGroup,
    materialTagOptions,
    reloadHistory,
    activeWorkspaceModule,
    setPendingDeleteGroup,
    materialDetailViewer,
    materialLibraryDialogOpen,
    setMaterialDetailViewer,
    mysqlSettingsOpen,
    settingsPanelLevel,
    setFeedbackCenterOpen,
    setImportTasksSheetOpen,
    setUploadProgress,
    setSelectedQuoteGroupId,
    materialComposerState,
    setBulkInput,
    materialDetailExpandedKeys,
    materialDetailVersionState,
    editingItemId,
    setEditingItemId,
    complexEditorCustomFields,
    setComplexEditorCustomFields,
    materialBatchState,
    setSelectedItemIds,
    setMoveTargetGroupId,
    setMergeTargetGroupId,
    setMoveNewGroupName,
    generationResultState,
    autoDeduplicate,
    generationCount,
    setAllowRepeat,
    setAutoDeduplicate,
    setIncludeIndex,
    setOutputFormat,
    generationSourceScope,
    setGroupRatios,
    setGenerationSourceScope,
    setSelectedMixedGroupIds,
    randomSeed,
    setGroupQuotas,
    resultText,
    resultCount,
    resultMediaPayload,
    resultMediaAssets,
    resultSource,
    setResultDensity,
    setResultDisplayMode,
    isResultFullscreen,
    lastSave,
  } = appWorkspaceState.bindings
  const generationCommandBridge = useCurrentGenerationCommand()
  const hierarchySource = generationResultState.generation.source.hierarchySource
  const generationCommandContext: CurrentGenerationCommandContext | null = activeWorkspaceModule === 'generator' && hierarchySource
    ? generationCommandBridge.status ?? { disabledReason: '正在打开生成设置', summary: '当前选择范围', target: hierarchySource.kind === 'categories' ? 'category' : hierarchySource.kind === 'selection' ? hierarchySource.target : hierarchySource.kind === 'category' ? 'library' : 'module' }
    : null
  const useMixedGroups = generationSourceScope !== null && generationSourceScope.kind !== 'group'
  const { notice, noticeTone, noticeId, setNotice } = useNoticeState()
  const feedback = useFeedbackSystem()
  // 背景库只在用户操作时调用确认，稳定引用避免每次渲染重新绑定。
  const confirmRef = useRef<((action: ConfirmAction) => Promise<boolean>) | null>(null)
  const requestBackgroundConfirm = useCallback((action: ConfirmAction) =>
    confirmRef.current?.(action) ?? Promise.resolve(false), [])
  const background = useBackgroundLibrary({
    personalizationActive: mysqlSettingsOpen && settingsPanelLevel === 'personalization',
    groupName: data?.groups.find((group) => group.id === selectedGroupId)?.name,
    isResultFullscreen,
    onNotice: setNotice,
    requestConfirm: requestBackgroundConfirm,
    resultCount,
    resultHistoryId: resultSource?.historyId ?? undefined,
    resultMediaAssets,
    resultMediaPayload,
    resultSourceLabel: resultSource?.label,
    resultText,
    statusOk: data?.status.ok ?? false,
  })
  const backgroundAssetTotalCount = background.totalCount
  const [busy, setBusy] = useState(false)
  const accessBackend = useAccessBackend()
  const appBackend = useAppBackend()
  const configTemplateBackend = useConfigTemplateBackend()
  const displayBackend = useDisplayBackend()
  const fileBackend = useFileBackend()
  const generationBackend = useGenerationBackend()
  const historyBackend = useHistoryBackend()
  const importBackend = useImportBackend()
  const materialBackend = useMaterialBackend()
  const memoryBackend = useMemoryBackend()
  const opsBackend = useOpsBackend()
  const openCapabilitiesBackend = useOpenCapabilitiesBackend()
  const quoteBackend = useQuoteBackend()
  const randomSelectionBackend = useRandomSelectionBackend()
  const smartViewBackend = useSmartViewBackend()
  const tagBackend = useTagBackend()
  // 中文注释：只有 AccessGate 验证成功或确认存在离线快照后才会加载本组件。
  const accessUnlocked = true
  const appDataController = useAppDataController({
    accessUnlocked,
    backend: appBackend,
    hasData: Boolean(data),
    selectedGroupId,
    reload: { history: reloadHistory, materials: reloadMaterials },
    setters: {
      core: { setBusy, setData, setDbConfig, setNotice, setSelectedGroupId, setUploadProgress },
      generation: {
        setAllowRepeat,
        setAutoDeduplicate,
        setGenerationSourceScope,
        setGroupQuotas,
        setGroupRatios,
        setIncludeIndex,
        setOutputFormat,
        setResultDensity,
        setResultDisplayMode,
        setSelectedMixedGroupIds,
      },
      material: {
        setBulkInput,
        setMaterialDetailViewer,
        setMergeTargetGroupId,
        setMoveNewGroupName,
        setMoveTargetGroupId,
        setSelectedItemIds,
      },
      quote: { setSelectedGroupId: setSelectedQuoteGroupId },
    },
  })
  const foundation = useAppShellFoundation({
    background,
    busy,
    events: {
      closeComplexMaterialEditor: () => materialDomain.complexMaterialEditor.actions.closeComplexMaterialEditor(),
      closeMaterialDetailViewer: () => materialDomain.materialDetailActions.actions.closeMaterialDetailViewer(),
      onThemeModeChange: updateThemeModeSetting,
    },
    setNotice,
    state: appWorkspaceState.domains,
  })
  const {
    actions: {
      closeSettings: closeMysqlSettingsDialog,
      updateActiveWorkspaceModule,
    },
    controllers: {
      dialog: appDialogController,
      documentImport: documentImportFocus,
      inspector,
    },
    environment: {
      browserAddress,
      materialVirtualRowHeight,
      viewportWidthBucket,
      workspacePermissions,
    },
    experience: {
      moveWorkspaceModulePreference,
      reorderWorkspaceModulePreference,
      recentOpenEntries,
      resetWorkspaceModulePreference,
      resolvedThemeMode,
      toggleThemeMode,
      updateThemeMode,
      workspaceModuleOrder,
    },
    focusAfterStateUpdate,
  } = foundation
  const openDocumentImport = documentImportFocus.actions.open
  const closeDocumentImport = documentImportFocus.actions.close
  const {
    cancelCurrentSave,
    cancelRequestedAction,
    closeMaterialLibraryDialog,
    confirmRequestedAction,
    openImageViewer,
    requestConfirm,
  } = appDialogController.actions
  useLayoutEffect(() => {
    confirmRef.current = requestConfirm
    return () => { confirmRef.current = null }
  }, [requestConfirm])
  const { refreshDialogContentKey } = appDialogController.a11y
  const themeMode = resolveBootThemeMode(data?.settings.theme, Boolean(data))
  const systemFacade = useAppSystemFacade({
    accessUnlocked,
    automation: {
      clearResultMedia: () => resultPresentation.clearResultMedia(),
      generate: () => generateContent(),
    },
    backends: {
      access: accessBackend,
      app: appBackend,
      configTemplate: configTemplateBackend,
      display: displayBackend,
      file: fileBackend,
      history: historyBackend,
      material: materialBackend,
      openCapabilities: openCapabilitiesBackend,
      ops: opsBackend,
      tag: tagBackend,
    },
    controllers: { background, data: appDataController, feedback },
    runtime: {
      busy,
      copyResult,
      getActiveWorkspaceModule: () => foundation.refs.activeWorkspaceModule.current,
      notice,
      openDocumentImport,
      openWorkspaceModule: (module) => workspaceNavigationActions.openWorkspaceModule(module),
      requestConfirm,
      selectGroup,
      setNotice,
      updateActiveWorkspaceModule,
    },
    template: {
      currentRandomConfig: () => ({
        version: 1,
        ...randomRuleSnapshot(generationCount, useMixedGroups ? null : selectedGroupId, randomSeed.trim()),
      }),
      setGenerationSource: setTemplateGenerationSource,
    },
    workspace: appWorkspaceState,
  })
  const {
    automationCenter,
    installPwa,
    actions: {
      displayFeedback: displayFeedbackActions,
      governance: { refreshData },
    },
    display: {
      actions: { applySelectedDisplayPreset, updateGroupDisplayConfigDraft },
      view: {
        activeDisplayConfigIssues,
        activeGroupDisplayConfig,
        activeResultDisplayConfig,
        effectiveDisplayDiagnosticsVisible,
        groupDisplayConfigs,
      },
    },
  } = systemFacade
  const {
    copyDisplayItem,
    reportDisplayProblem,
    updateDisplayDiagnosticsVisible,
  } = displayFeedbackActions
  const materialDomain = useAppMaterialDomainController({
    backends: {
      app: appBackend,
      file: fileBackend,
      generation: generationBackend,
      imports: importBackend,
      material: materialBackend,
      quote: quoteBackend,
      random: randomSelectionBackend,
      smartView: smartViewBackend,
    },
    runtime: {
      automationCenter,
      busy,
      copyText: copyResult,
      data: appDataController,
      dialog: appDialogController,
      focusAfterStateUpdate,
      persistSettings: async (partial) => {
        await displayFeedbackActions.persistSettings(partial)
      },
      setNotice,
      setUndoableBatchNotice,
    },
    navigation: {
      openDocumentImport: () => openDocumentImport(),
      openWorkspaceModule: (module) => workspaceNavigationActions.openWorkspaceModule(module),
      updateActiveWorkspaceModule,
    },
    refs: {
      composer: foundation.refs.composer,
      editor: foundation.refs.editor,
      imports: foundation.refs.imports,
      materialDetail: foundation.refs.materialDetail,
    },
    state: {
      activeGroupDisplayConfig,
      workspace: appWorkspaceState.domains,
    },
  })
  const {
    complexMaterialEditor,
    importPreviewActions,
    importSessionController,
    materialComposerActions,
    materialDetailActions,
    materialItemActions,
    materialLibraryActions,
    quotes,
  } = materialDomain
  const {
    changeImportPreviewStrategy,
    closeImportPreview,
    confirmImportPreview,
    importText,
  } = importPreviewActions.actions
  const { confirmBatchDeleteItems, confirmClearGroupItems, updateMaterialMeta } = materialItemActions
  const {
    confirmDeleteGroup,
    exportCurrentGroupCustomFields,
    importCustomFieldEntries,
    saveGroupDisplayConfig,
    saveGroupFieldSchema,
  } = materialLibraryActions
  const { runningSessions: runningImportSessions } = importSessionController
  const {
    addDocumentDrafts,
    applySmartSeparatorPreview,
    saveDocumentDrafts,
    saveSmartSeparatorSettings,
    updateSmartSeparatorPreview,
  } = materialComposerActions.actions
  const {
    beginMaterialEdit,
    openMaterialDetailViewer,
  } = materialDetailActions.actions
  const materialDetailPayload = useMemo(
    () => materialDetailViewer ? materialPayloadFromItem(materialDetailViewer.item, materialDetailViewer.assets) : null,
    [materialDetailViewer],
  )
  const foundationResources = useAppFoundationResources({
    accessUnlocked,
    appData: appDataController,
    backends: {
      app: appBackend,
      generation: generationBackend,
      history: historyBackend,
      material: materialBackend,
      smartView: smartViewBackend,
    },
    foundation,
    setNotice,
    state: appWorkspaceState.domains,
  })
  const {
    applyRandomStats,
    loadMoreHistory,
    loadMoreMaterials,
    loadRandomStats,
  } = foundationResources
  const generationDomain = useAppGenerationDomainController({
    backends: {
      file: fileBackend,
      generation: generationBackend,
      history: historyBackend,
      material: materialBackend,
      memory: memoryBackend,
      random: randomSelectionBackend,
      smartView: smartViewBackend,
    },
    runtime: {
      applyRandomStats,
      busy,
      data: appDataController,
      feedback,
      requestConfirm,
      setBusy,
      setNotice,
      updateActiveWorkspaceModule,
    },
    navigation: {
      openMaterialLibrary: (groupId) => workspaceNavigationActions.openMaterialLibrary(groupId),
      openWorkspaceModule: (module) => workspaceNavigationActions.openWorkspaceModule(module),
    },
    refs: foundation.refs.generation,
    state: {
      recentOpenEntries,
      resultAmbientVisual: background.resultAmbientVisual,
      workspace: appWorkspaceState.domains,
    },
    system: systemFacade,
    material: materialDomain,
  })
  const {
    core: {
      activeAmbientVisual,
      execution: generationExecution,
      rules: generationRules,
      view: workspaceDerivedView,
    },
    history: historyActions,
    memory: memoryActions,
    presets: generationPresets,
    presentation: resultPresentation,
    randomSimulation,
    source: generationSourceActions,
    workflow: resultWorkflow,
  } = generationDomain
  const {
    activeMixedGroupIds,
    availableUniqueValueCount,
    effectiveSelectedMixedGroupIds,
    generationWeightMode,
    randomBaseFilters,
    randomFairnessRule,
    randomPoolRisk,
    randomQuotaRules,
    randomQuotaSummary,
  } = generationRules
  const {
    canGenerateFromCurrentGroup,
    complexEditorTextSummary,
    fallbackResultItems,
    leechReviews,
    randomCandidateSummary,
    statusOk,
  } = workspaceDerivedView
  const { cancelGeneration, generate: generateContent, randomRuleSnapshot } = generationExecution
  async function generate() {
    if (activeWorkspaceModule === 'generator' && hierarchySource) {
      if (await generationCommandBridge.execute()) return
      // 节点工作区加载或重新挂载期间，也不能误抽之前的素材内容范围。
      return
    }
    await generateContent()
  }
  const { hasStructuredResult, hiddenResultCount, resultPageSize } = resultPresentation.view
  const { loadMoreResults, toggleResultExpanded } = resultPresentation
  const {
    changeGenerationSource,
    deleteSmartView,
    openImportTargetGroup,
    previewSmartView,
    saveSmartView,
    updateCustomGenerationGroup,
    updateGenerationMixedMode,
  } = generationSourceActions
  const { copyGeneratedResult, exportResult, loadSampleMaterials } = resultWorkflow
  const { exportRandomStats, requestClearRandomStats, runRandomSimulation } = randomSimulation
  const { applyPreset, requestDeletePreset, savePreset } = generationPresets
  const { exportFilteredHistory, openFeedbackHistory, requestClearHistory } = historyActions
  const {
    backfillMemory,
    closeMemoryReview,
    masterActiveMemoryReview,
    openMemoryCardManager,
    rateMemoryReview,
    requestMemoryNotificationPermission,
    resolveActiveMemorySnapshot,
    saveMemoryCardSelection,
    saveMemoryReviewNote,
    undoLastMemoryReview,
  } = memoryActions

  async function copyResult(text = resultText, options?: { notify?: boolean }) {
    return generationDomain.copyResult(text, options)
  }
  async function selectGroup(groupId: number, options?: { syncGenerationSource?: boolean }) {
    return generationDomain.source.selectGroup(groupId, options)
  }
  function setTemplateGenerationSource(
    mixed: boolean,
    groupIds: number[],
    targetGroupId?: number,
    persist = true,
  ) {
    generationDomain.source.setTemplateGenerationSource(mixed, groupIds, targetGroupId, persist)
  }
  async function persistSettings(partial: Partial<AppSettings>) {
    await displayFeedbackActions.persistSettings(partial)
  }
  function updateThemeModeSetting(mode: UserThemeMode) {
    displayFeedbackActions.updateThemeModeSetting(mode)
  }
  function setUndoableBatchNotice(message: string) {
    displayFeedbackActions.setUndoableBatchNotice(message)
  }
  const globalSearch = useAppGlobalSearch({
    backend: appBackend,
    setNotice,
    state: appWorkspaceState.domains,
  })
  const workspaceNavigationActions = useAppFoundationNavigation({
    appData: appDataController,
    background,
    events: {
      openMaterialDetail: (item) => {
        void openMaterialDetailViewer(item, null)
      },
      selectGroup,
      selectQuoteGroup: materialDomain.quotes.spotlight.selectGroup,
      updateQuoteSpotlightPreference: materialDomain.quotes.spotlight.updatePreference,
    },
    foundation,
    globalSearch,
    setNotice,
    state: appWorkspaceState.domains,
  })
  const {
    openGlobalSearchCommand,
    openMaterialLibrary,
    openSystemSettingsPersonalization,
    openWorkspaceModule,
  } = workspaceNavigationActions
  const { commandPaletteItems } = useAppCommandCenter({
    accessUnlocked,
    controllers: {
      material: materialDomain,
      system: systemFacade,
    },
    derived: workspaceDerivedView,
    foundation,
    generationRules: { randomPoolRisk },
    navigation: workspaceNavigationActions,
    runtime: {
      busy,
      copyResult: async () => { await copyGeneratedResult() },
      generate: () => generate(),
      generationContext: generationCommandContext,
    },
    state: appWorkspaceState.domains,
  })

  const materialsRouteProps = createAppMaterialsRoutePresenter({
    runtime: { activeWorkspaceModule, busy, data, dbConfig, selectedGroupId },
    metrics: {
      backgroundAssetTotalCount,
      runningImportCount: runningImportSessions.length,
    },
    queries: workspaceQueries,
    library: {
      actions: materialLibraryActions,
      closeDialog: closeMaterialLibraryDialog,
      dialogOpen: materialLibraryDialogOpen,
      requestedLibrary: appWorkspaceState.domains.overlays.material.hierarchyLibraryRequest,
      openBackgrounds: openSystemSettingsPersonalization,
      openGroup: openMaterialLibrary,
      rowHeight: materialVirtualRowHeight,
      setImportTasksSheetOpen,
      setPendingDeleteGroup,
    },
    composer: {
      controller: materialComposerActions,
      lastSave,
      refs: {
        bulkTextarea: foundation.refs.composer.bulkTextarea,
        complexImageInput: foundation.refs.composer.complexImageInput,
        complexTextarea: foundation.refs.composer.complexTextarea,
      },
      state: materialComposerState,
    },
    settings: { autoDeduplicate, persist: persistSettings, setAutoDeduplicate },
    imports: { importText, openDocumentImport, onNotice: setNotice, openLibraryFileImport: documentImportFocus.actions.openFile },
    items: {
      actions: materialItemActions,
      batch: materialBatchState,
      beginEdit: beginMaterialEdit,
      editingItemId,
      markdownConfig: activeResultDisplayConfig?.markdown,
      openDetail: openMaterialDetailViewer,
      setEditingItemId,
    },
    pagination: { loadMore: loadMoreMaterials },
    samples: { load: loadSampleMaterials },
  })

  const { generatorInspectorProps, generatorRouteProps } = createGeneratorViewModels({
    common: {
      busy,
      data,
      fallbackDbConfig: dbConfig,
      generation: generationResultState,
      rules: {
        activeMixedGroupIds,
        availableUniqueValueCount,
        effectiveSelectedMixedGroupIds,
        generationWeightMode,
        randomBaseFilters,
        randomFairnessRule,
        randomPoolRisk,
        randomQuotaRules,
        randomQuotaSummary,
      },
      statusOk,
    },
    actions: {
      cancelGeneration,
      display: displayFeedbackActions,
      displayConfig: {
        onApplyPreset: applySelectedDisplayPreset,
        onSave: saveGroupDisplayConfig,
        onUpdateConfig: updateGroupDisplayConfigDraft,
      },
      generate,
      generationCommandChanged: generationCommandBridge.register,
      generationCommandContext,
      prepareHierarchySource: (scope) => generationSourceActions.changeGenerationSource(scope, undefined, { preserveHierarchy: true }),
      hierarchy: generationDomain.hierarchy.generateFromGroup,
      openDocumentImport,
      openFeedbackCenter: () => setFeedbackCenterOpen(true),
      openImageViewer,
      openMaterialLibrary,
      openMaterialsWorkspace: () => openWorkspaceModule('materials'),
      openMemoryCardManager,
      overview: {
        onDeleteSmartView: deleteSmartView,
        onPreviewSmartView: previewSmartView,
        onSaveSmartView: saveSmartView,
        onScopeChange: changeGenerationSource,
      },
      presentation: resultPresentation,
      presets: { applyPreset, requestDeletePreset, savePreset },
      random: { exportRandomStats, loadRandomStats, requestClearRandomStats, runRandomSimulation },
      result: resultWorkflow,
      source: { updateCustomGenerationGroup, updateGenerationMixedMode },
    },
    route: {
      active: activeWorkspaceModule === 'generator',
      activeAmbientVisual,
      activeResultDisplayConfig,
      canGenerateFromCurrentGroup,
      description: randomCandidateSummary,
      fallbackResultItems,
      feedback,
      groupDisplayConfigs,
      selectedGroupId,
    },
    inspector: {
      activeDisplayConfigIssues,
      activeGroupDisplayConfig,
      canGenerateFromCurrentGroup,
      materialTagOptions,
      randomCandidateSummary,
      selectedGroup,
    },
  })

  const workspaceInspectorProps = createWorkspaceInspectorPresenter({
    shell: {
      activeModule: activeWorkspaceModule,
      close: inspector.actions.close,
      visible: inspector.view.visible,
    },
    generator: generatorInspectorProps,
    runtime: { busy, data, selectedGroupId },
    queries: workspaceQueries,
    materials: {
      activeGroupDisplayConfig,
      composer: materialComposerState,
      openDocumentImport,
      openLibrary: openMaterialLibrary,
    },
    history: {
      actions: { exportFilteredHistory, requestClearHistory },
      loadMore: loadMoreHistory,
    },
    memory: {
      actions: { backfillMemory, requestMemoryNotificationPermission, undoLastMemoryReview },
      leechCount: leechReviews.length,
    },
    navigation: { openWorkspaceModule, refresh: refreshData },
  })

  const systemDialogsProps = systemFacade.createDialogs({
    common: { browserAddress, onDeferredReady: refreshDialogContentKey },
    commandPalette: { commands: commandPaletteItems, onSearch: openGlobalSearchCommand },
    feedback: { openHistory: openFeedbackHistory },
    preferences: {
      actions: {
        moveWorkspaceModule: moveWorkspaceModulePreference,
        reorderWorkspaceModule: reorderWorkspaceModulePreference,
        resetWorkspaceModuleOrder: resetWorkspaceModulePreference,
        themeModeChange: updateThemeMode,
      },
      closeSettings: closeMysqlSettingsDialog,
      themeMode,
      workspaceModuleOrder,
    },
    result: {
      view: { fallbackItems: fallbackResultItems, hasStructuredResult, hiddenResultCount, resultPageSize },
      actions: {
        copy: copyGeneratedResult,
        export: exportResult,
        loadMore: loadMoreResults,
        openImage: openImageViewer,
        toggleExpanded: toggleResultExpanded,
      },
    },
  })
  const libraryDialogsProps = createLibraryDialogsProps({
    common: { busy, data, statusOk, generationEnabled: activeWorkspaceModule === 'generator' },
    controllers: {
      composer: materialComposerState,
      editor: appWorkspaceState.domains.material.editor,
      editorActions: complexMaterialEditor,
      generation: generationResultState,
      importMemory: appWorkspaceState.domains.importsMemory,
      importSessions: importSessionController,
      materialDetail: materialDetailActions,
      overlays: appWorkspaceState.domains.overlays,
      queries: workspaceQueries,
      quotes,
    },
    complexEditor: {
      customFields: complexEditorCustomFields,
      onOpenImage: openImageViewer,
      requestConfirm,
      setCustomFields: setComplexEditorCustomFields,
      textSummary: complexEditorTextSummary,
    },
    customFields: {
      onExport: exportCurrentGroupCustomFields,
      onImport: importCustomFieldEntries,
      onSave: saveGroupFieldSchema,
    },
    importTasks: {
      onOpenDocumentImport: openDocumentImport,
      onOpenTargetGroup: openImportTargetGroup,
    },
    materialDetail: {
      onOpenRandomGenerator: () => {
        updateActiveWorkspaceModule('generator')
        materialDetailActions.actions.changeMaterialDetailMode('random')
      },
      dialogRef: foundation.refs.materialDetail.detailDialog,
      expandedKeys: materialDetailExpandedKeys,
      onCopyDisplay: copyDisplayItem,
      onCopyText: copyResult,
      onOpenImage: openImageViewer,
      onUpdateDiagnosticsVisible: updateDisplayDiagnosticsVisible,
      onUpdateMeta: updateMaterialMeta,
      payload: materialDetailPayload,
      showDiagnostics: effectiveDisplayDiagnosticsVisible,
      displayConfig: activeResultDisplayConfig,
      displayConfigs: groupDisplayConfigs,
      version: materialDetailVersionState,
    },
    quotes: { inputRef: foundation.refs.quoteInput, loadPage: quoteBackend.loadQuotePage },
    separator: {
      onApply: applySmartSeparatorPreview,
      onChange: updateSmartSeparatorPreview,
      onSaveSettings: saveSmartSeparatorSettings,
    },
  })
  const { importDialogsProps, memoryDialogsProps } = createImportMemoryDialogsProps({
    common: {
      busy,
      data,
      onDeferredReady: refreshDialogContentKey,
      selectedGroup,
      selectedGroupId,
      statusOk,
    },
    controllers: { feedback },
    state: {
      composer: materialComposerState,
      generation: generationResultState,
      importMemory: appWorkspaceState.domains.importsMemory,
      overlays: appWorkspaceState.domains.overlays,
    },
    documentImport: {
      initialFile: documentImportFocus.initialFile,
      onAddDrafts: addDocumentDrafts,
      onClose: closeDocumentImport,
      onNotice: setNotice,
      onSaveDrafts: saveDocumentDrafts,
    },
    importPreview: {
      onCancel: closeImportPreview,
      onConfirm: confirmImportPreview,
      onStrategyChange: changeImportPreviewStrategy,
    },
    confirmations: {
      onBatchDelete: confirmBatchDeleteItems,
      onClearGroup: confirmClearGroupItems,
      onDeleteGroup: confirmDeleteGroup,
      onRequestedActionCancel: cancelRequestedAction,
      onRequestedActionConfirm: confirmRequestedAction,
    },
    memory: {
      display: {
        displayConfig: activeResultDisplayConfig,
        displayConfigs: groupDisplayConfigs,
        showDiagnostics: effectiveDisplayDiagnosticsVisible,
      },
      onCloseStudy: closeMemoryReview,
      onCopyDisplay: copyDisplayItem,
      onFeedback: reportDisplayProblem,
      onMaster: masterActiveMemoryReview,
      onOpenImage: openImageViewer,
      onRate: rateMemoryReview,
      onResolveSnapshot: resolveActiveMemorySnapshot,
      onSaveCardSelection: saveMemoryCardSelection,
      onSaveNote: saveMemoryReviewNote,
      onToggleExpanded: toggleResultExpanded,
    },
  })

  const appWorkspaceViewProps = createAppWorkspaceViewProps({
    common: {
      markdownConfig: activeResultDisplayConfig?.markdown,
      busy,
      derived: workspaceDerivedView,
      experience: { resolvedThemeMode, workspaceModuleOrder, workspacePermissions },
      notice,
      noticeTone,
      noticeId,
      refs: {
        globalSearchInput: foundation.refs.globalSearchInput,
        systemSettingsTrigger: foundation.refs.systemSettingsTrigger,
      },
      viewportWidthBucket,
      views: {
        dialogs: {
          import: importDialogsProps,
          library: libraryDialogsProps,
          memory: memoryDialogsProps,
          onDeferredReady: refreshDialogContentKey,
          system: systemDialogsProps,
        },
        generatorRoute: generatorRouteProps,
        inspector: workspaceInspectorProps,
        materialsRoute: materialsRouteProps,
      },
    },
    controllers: {
      data: appDataController,
      feedback,
      globalSearch,
      inspector,
      navigation: workspaceNavigationActions,
      quotes,
    },
    actions: {
      cancelCurrentSave,
      history: historyActions,
      installPwa,
      loadMoreHistory,
      memory: memoryActions,
      persistSettings,
      refreshData,
      togglePinnedMaterialGroup: materialLibraryActions.togglePinnedMaterialGroup,
      reorderPinnedMaterialGroup: materialLibraryActions.reorderPinnedMaterialGroup,
      setNotice,
      toggleThemeMode,
    },
    state: appWorkspaceState.domains,
  })

  return <AppWorkspaceView {...appWorkspaceViewProps} />
}


export default App