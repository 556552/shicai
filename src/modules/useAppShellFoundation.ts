import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useMemo,
  useRef,
} from 'react'
import type { UserThemeMode } from './userExperience'
import type {
  ImportTaskSession,
  MaterialDetail,
  MaterialItem,
} from './appSupport'
import type {
  useAppBackend,
  useGenerationBackend,
  useHistoryBackend,
  useMaterialBackend,
  useSmartViewBackend,
} from './backendHooks'
import type { AppDataController } from './useAppDataController'
import { useAppDialogController } from './useAppDialogController'
import { useOverlayPresenceKey } from './overlayPresence'
import { useDocumentImportFocus } from './useDocumentImportFocus'
import { useExperiencePreferences } from './useExperiencePreferences'
import {
  useDialogAutofocus,
  useViewportWidth,
} from './useAppEnvironment'
import { mobileViewForWorkspace, useFocusAfterStateUpdate, writeStoredWorkspaceModule } from './appRuntime'
import {
  MATERIAL_VIRTUAL_MOBILE_ROW_HEIGHT,
  MATERIAL_VIRTUAL_ROW_HEIGHT,
} from './appRuntimeConstants'
import { resolveBootThemeMode } from './userExperience'
import type { AppWorkspaceState } from './useAppWorkspaceState'
import type { useBackgroundLibrary } from './useBackgroundLibrary'
import type { useGlobalSearch } from './useGlobalSearch'
import { useWorkspaceInspectorController } from './useWorkspaceInspectorController'
import { useWorkspaceNavigationActions } from './useWorkspaceNavigationActions'
import { useWorkspaceResourceController } from './useWorkspaceResourceController'
import type { QuoteSpotlightPreference } from './quoteSpotlightPreferences'
import type { WorkspaceModule } from './workspaceRegistry'

const MATERIAL_LIST_VIEWPORT_BREAKPOINTS = [781] as const

type WorkspaceDomains = AppWorkspaceState['domains']
type BackgroundController = ReturnType<typeof useBackgroundLibrary>
type GlobalSearchController = ReturnType<typeof useGlobalSearch>
type MutableValue<T> = { current: T }

function setMutableValue<T>(target: MutableValue<T>, value: T) {
  target.current = value
}

export type AppShellFoundationOptions = {
  background: Pick<BackgroundController,
    | 'detailAsset'
    | 'getLibraryTrigger'
    | 'libraryOpen'
    | 'setDetailAsset'
    | 'setLibraryOpen'
  >
  busy: boolean
  events: {
    closeComplexMaterialEditor: () => void
    closeMaterialDetailViewer: () => void
    onThemeModeChange: (mode: UserThemeMode) => void
  }
  setNotice: Dispatch<SetStateAction<string>>
  state: WorkspaceDomains
}

function dialogStateKey(state: WorkspaceDomains, background: AppShellFoundationOptions['background']) {
  const { generation, importsMemory, material, overlays, queries, quote } = state
  return [
    importsMemory.memory.activeReview ? `memory:${importsMemory.memory.activeReview.id}` : '',
    importsMemory.memory.cardManager ? `memory-cards:${importsMemory.memory.cardManager.historyId}` : '',
    overlays.system.commandPaletteOpen ? 'command' : '',
    overlays.system.conflictCenterOpen ? 'sync-conflicts' : '',
    material.editor.complexEditorItem ? `editor:${material.editor.complexEditorItem.id}` : '',
    overlays.confirmation.action ? `confirm:${overlays.confirmation.action.title}` : '',
    material.composer.documentImportOpen ? 'document-import' : '',
    overlays.system.feedbackCenterOpen ? 'feedback-center' : '',
    overlays.material.imageViewer ? `image:${overlays.material.imageViewer.index}` : '',
    importsMemory.imports.preview ? `import-preview:${importsMemory.imports.preview.fileName}` : '',
    importsMemory.imports.reportSession ? `import-report:${importsMemory.imports.reportSession.id}` : '',
    importsMemory.imports.tasksSheetOpen ? 'import-tasks' : '',
    background.detailAsset ? `background:${background.detailAsset.id}` : '',
    background.libraryOpen ? 'background-library' : '',
    generation.result.fullscreen ? 'fullscreen-result' : '',
    overlays.material.detailViewer ? `material:${overlays.material.detailViewer.item.id}` : '',
    overlays.material.libraryDialogOpen ? 'material-library' : '',
    overlays.system.settingsOpen ? 'settings' : '',
    overlays.system.widgetPreviewOpen ? 'widget-preview' : '',
    queries.material.customFieldsDialog.open ? 'custom-fields' : '',
    importsMemory.memory.timeline.length ? `memory-timeline:${importsMemory.memory.timeline.length}` : '',
    overlays.confirmation.pendingBatchDeleteIds.length
      ? `batch-delete:${overlays.confirmation.pendingBatchDeleteIds.length}`
      : '',
    overlays.confirmation.pendingClearGroup ? `clear:${overlays.confirmation.pendingClearGroup.id}` : '',
    overlays.confirmation.pendingDeleteGroup ? `delete:${overlays.confirmation.pendingDeleteGroup.id}` : '',
    quote.workspace.quoteManagerOpen ? 'quote-manager' : '',
    material.composer.smartSeparatorPreview
      ? `separator:${material.composer.smartSeparatorPreview.result.blockCount}`
      : '',
  ].filter(Boolean).join('|')
}

/** 中文注释：集中持有应用壳层的视口、偏好、焦点、弹层和跨领域运行时 refs。 */
export function useAppShellFoundation({
  background,
  busy,
  events,
  setNotice,
  state,
}: AppShellFoundationOptions) {
  const { core, generation, importsMemory, material, overlays, queries, quote } = state
  const viewportWidthBucket = useViewportWidth()
  const materialListViewportBucket = useViewportWidth(1440, MATERIAL_LIST_VIEWPORT_BREAKPOINTS, { compactLandscape: false })
  const materialVirtualRowHeight = materialListViewportBucket >= MATERIAL_LIST_VIEWPORT_BREAKPOINTS[0]
    ? MATERIAL_VIRTUAL_ROW_HEIGHT
    : MATERIAL_VIRTUAL_MOBILE_ROW_HEIGHT
  const activeWorkspaceModuleRef = useRef(core.activeWorkspaceModule)
  const bulkTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexTextAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexEditorTextAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const complexEditorRequestRef = useRef<{ sequence: number; controller: AbortController | null }>({ sequence: 0, controller: null })
  const complexImageInputRef = useRef<HTMLInputElement | null>(null)
  const complexEditorImageInputRef = useRef<HTMLInputElement | null>(null)
  const quoteInputRef = useRef<HTMLTextAreaElement | null>(null)
  const systemSettingsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const globalSearchInputRef = useRef<HTMLInputElement | null>(null)
  const saveCancelRequestedRef = useRef(false)
  const currentImportSessionRef = useRef<ImportTaskSession | null>(null)
  const syncedCompletedImportRef = useRef<Set<string>>(new Set())
  const materialDetailCacheRef = useRef(new Map<string, MaterialDetail>())
  const materialDetailRequestRef = useRef<{ sequence: number; controller: AbortController | null }>({
    sequence: 0,
    controller: null,
  })
  const materialVersionRequestRef = useRef<{ sequence: number; controller: AbortController | null }>({
    sequence: 0,
    controller: null,
  })
  const materialDetailTriggerRef = useRef<HTMLElement | null>(null)
  const materialDetailDialogRef = useRef<HTMLDivElement | null>(null)
  const materialLibraryTriggerRef = useRef<HTMLElement | null>(null)
  const generationCancelRequestedRef = useRef(false)
  const generationAbortControllerRef = useRef<AbortController | null>(null)
  const focusAfterStateUpdate = useFocusAfterStateUpdate()
  const experience = useExperiencePreferences({
    themeMode: resolveBootThemeMode(core.data?.settings.theme, Boolean(core.data)),
    onThemeModeChange: events.onThemeModeChange,
  })
  const inspector = useWorkspaceInspectorController({
    layout: {
      activeModule: core.activeWorkspaceModule,
      mobileView: overlays.navigation.mobileView,
      viewportWidthBucket,
    },
    preferences: {
      modeFor: experience.inspectorModeFor,
      updateMode: experience.updateInspectorModePreference,
    },
  })
  const documentImport = useDocumentImportFocus({
    open: material.composer.documentImportOpen,
    setOpen: material.composer.setDocumentImportOpen,
  })

  const closeSettings = useCallback(() => {
    overlays.system.setSettingsOpen(false)
    focusAfterStateUpdate(systemSettingsTriggerRef.current)
  }, [focusAfterStateUpdate, overlays.system])
  const requestSaveCancellation = useCallback(() => {
    saveCancelRequestedRef.current = true
  }, [])
  const overlayPresenceKey = useOverlayPresenceKey()
  const stateKey = [dialogStateKey(state, background), overlayPresenceKey].filter(Boolean).join('|')
  const dialog = useAppDialogController({
    a11y: { stateKey },
    closers: {
      background: {
        closeDetail: () => background.setDetailAsset(null),
        closeLibrary: () => background.setLibraryOpen(false),
        getLibraryTrigger: background.getLibraryTrigger,
      },
      documentImport: {
        close: documentImport.actions.close,
        resolveRestoreFocusTarget: documentImport.focus.resolveRestoreTarget,
      },
      imports: {
        closePreview: () => importsMemory.imports.setPreview(null),
        closeReport: () => importsMemory.imports.setReportSession(null),
        closeTasks: () => importsMemory.imports.setTasksSheetOpen(false),
      },
      material: {
        closeDetail: events.closeMaterialDetailViewer,
        closeEditor: events.closeComplexMaterialEditor,
      },
      memory: {
        closeCardManager: () => importsMemory.memory.setCardManager(null),
        closeStudy: () => {
          importsMemory.memory.setActiveReview(null)
          importsMemory.memory.setReviewDetail(null)
          importsMemory.memory.setAnswerVisible(false)
          importsMemory.memory.setConfidence('')
          importsMemory.memory.setActiveFeedbackLoopId(null)
          importsMemory.memory.setStudyError('')
        },
        closeTimeline: () => {
          importsMemory.memory.setTimeline([])
          importsMemory.memory.setTimelineTitle('')
        },
      },
      overlays: {
        closeCommandPalette: () => overlays.system.setCommandPaletteOpen(false),
        closeConflictCenter: () => overlays.system.setConflictCenterOpen(false),
        closeCustomFields: () => queries.material.customFieldsDialog.setOpen(false),
        closeFeedbackCenter: () => overlays.system.setFeedbackCenterOpen(false),
        closeWidgetPreview: () => overlays.system.setWidgetPreviewOpen(false),
      },
      quote: {
        cancelEditing: () => {
          quote.workspace.setEditingQuoteId(null)
          quote.workspace.setEditingQuoteValue('')
          quote.workspace.setEditingQuoteWeight(1)
        },
        closeManager: () => quote.workspace.setQuoteManagerOpen(false),
      },
      result: { closeFullscreen: () => generation.result.setFullscreen(false) },
      separator: { closePreview: () => material.composer.setSmartSeparatorPreview(null) },
      settings: { close: closeSettings, getTrigger: () => systemSettingsTriggerRef.current },
    },
    confirmation: {
      action: overlays.confirmation.action,
      clearPendingBatchDelete: () => overlays.confirmation.setPendingBatchDeleteIds([]),
      clearPendingGroupDelete: () => overlays.confirmation.setPendingDeleteGroup(null),
      clearPendingGroupItems: () => overlays.confirmation.setPendingClearGroup(null),
      hasPendingGroupDelete: Boolean(overlays.confirmation.pendingDeleteGroup),
      hasPendingGroupItems: Boolean(overlays.confirmation.pendingClearGroup),
      pendingBatchDeleteCount: overlays.confirmation.pendingBatchDeleteIds.length,
      setAction: overlays.confirmation.setAction,
    },
    imageViewer: { setViewer: overlays.material.setImageViewer },
    materialLibrary: {
      busy,
      setBatchTagValue: material.batch.setBatchTagValue,
      setEditingItemId: material.detail.setEditingItemId,
      setMoveTargetGroupId: material.batch.setMoveTargetGroupId,
      setOpen: overlays.material.setLibraryDialogOpen,
      setSelectedItemIds: material.batch.setSelectedItemIds,
      composer: {
        setComplexDrafts: material.composer.setComplexDrafts,
        setComplexImages: material.composer.setComplexImages,
        setComplexSourceArtifact: material.composer.setComplexSourceArtifact,
        setComplexText: material.composer.setComplexText,
        setComplexTitle: material.composer.setComplexTitle,
        setExpandedComplexDraftIds: material.composer.setExpandedComplexDraftIds,
        setInputMode: material.composer.setMaterialInputMode,
        setIsDraggingImages: material.composer.setIsDraggingImages,
      },
    },
    refs: { materialLibraryTrigger: materialLibraryTriggerRef },
    runtime: { setNotice },
    save: { requestCancellation: requestSaveCancellation },
  })

  function updateActiveWorkspaceModule(module: WorkspaceModule) {
    activeWorkspaceModuleRef.current = module
    writeStoredWorkspaceModule(module)
    core.setActiveWorkspaceModule(module)
    // 切到非素材模块时收起「素材库/搜索」手机视图，避免 generator 仍带着 mobile-view-groups。
    if (module !== 'materials') overlays.navigation.setMobileView(mobileViewForWorkspace(module))
  }

  return {
    actions: {
      closeSettings,
      updateActiveWorkspaceModule,
    },
    controllers: {
      dialog,
      documentImport,
      inspector,
    },
    environment: {
      browserAddress: typeof window === 'undefined' ? '' : window.location.origin,
      materialVirtualRowHeight,
      viewportWidthBucket,
      workspacePermissions: useMemo<ReadonlySet<string>>(() => new Set(['*']), []),
    },
    experience,
    focusAfterStateUpdate,
    refs: {
      activeWorkspaceModule: activeWorkspaceModuleRef,
      composer: {
        bulkTextarea: bulkTextareaRef,
        complexImageInput: complexImageInputRef,
        complexTextarea: complexTextAreaRef,
      },
      editor: {
        request: complexEditorRequestRef,
        imageInput: complexEditorImageInputRef,
        textarea: complexEditorTextAreaRef,
      },
      generation: {
        abortController: generationAbortControllerRef,
        cancelRequested: generationCancelRequestedRef,
      },
      globalSearchInput: globalSearchInputRef,
      imports: {
        cancelRequested: saveCancelRequestedRef,
        currentSession: currentImportSessionRef,
        synchronizedCompleted: syncedCompletedImportRef,
      },
      materialDetail: {
        cache: materialDetailCacheRef,
        detailDialog: materialDetailDialogRef,
        detailRequest: materialDetailRequestRef,
        detailTrigger: materialDetailTriggerRef,
        versionRequest: materialVersionRequestRef,
      },
      materialLibraryTrigger: materialLibraryTriggerRef,
      quoteInput: quoteInputRef,
      systemSettingsTrigger: systemSettingsTriggerRef,
    },
  }
}

export type AppShellFoundation = ReturnType<typeof useAppShellFoundation>

export type AppFoundationResourceOptions = {
  accessUnlocked: boolean
  appData: AppDataController
  backends: {
    app: ReturnType<typeof useAppBackend>
    generation: ReturnType<typeof useGenerationBackend>
    history: ReturnType<typeof useHistoryBackend>
    material: ReturnType<typeof useMaterialBackend>
    smartView: ReturnType<typeof useSmartViewBackend>
  }
  foundation: AppShellFoundation
  setNotice: Dispatch<SetStateAction<string>>
  state: WorkspaceDomains
}

/** 保持原资源 effect 的调用阶段，避免分页和领域 controller 之间发生时序漂移。 */
export function useAppFoundationResources({
  accessUnlocked,
  appData,
  backends,
  foundation,
  setNotice,
  state,
}: AppFoundationResourceOptions) {
  const { core, generation, material, queries, quote } = state
  useDialogAutofocus(Boolean(state.overlays.material.detailViewer), foundation.refs.materialDetail.detailDialog)
  return useWorkspaceResourceController({
    actions: { loadDataForGroup: appData.loadDataForGroup },
    backends,
    lifecycle: {
      resetForSelectedGroup: () => {
        material.composer.setComplexTitle('')
        material.composer.setComplexText('')
        material.composer.setComplexSourceArtifact(null)
        material.composer.setComplexImages([])
        material.composer.setComplexDrafts([])
        material.composer.setExpandedComplexDraftIds(new Set())
        material.composer.setIsDraggingImages(false)
        material.editor.setComplexEditorItem(null)
        queries.material.setFilters.resetCustomField()
      },
    },
    queries: {
      history: queries.history.payload,
      historyReloadKey: queries.history.page.reloadKey,
      material: queries.material.payload,
      materialReloadKey: queries.material.page.reloadKey,
    },
    refs: {
      bulkInput: {
        group: appData.refs.bulkInputGroupRef,
        reloadGroup: appData.refs.bulkInputReloadGroupRef,
        snapshot: appData.refs.bulkInputSnapshotRef,
      },
      dataLoadRequest: appData.refs.dataLoadRequestRef,
      queryKeys: {
        history: appData.refs.loadedHistoryQueryKeyRef,
        material: appData.refs.loadedMaterialQueryKeyRef,
      },
    },
    runtime: {
      activeWorkspaceModule: core.activeWorkspaceModule,
      browserMode: appData.browserMode,
      isOnline: appData.connectivity.isOnline,
      resourceRefreshEnabled: accessUnlocked && Boolean(core.data?.status.ok),
      statusOk: Boolean(core.data?.status.ok),
    },
    setters: {
      data: { setData: core.setData, setNotice },
      generation: {
        setAllowRepeat: generation.generation.core.setAllowRepeat,
        setAutoDeduplicate: generation.generation.core.setAutoDeduplicate,
        setGenerationSourceScope: generation.generation.source.setScope,
        setGroupQuotas: generation.random.advanced.setGroupQuotas,
        setGroupRatios: generation.generation.source.setGroupRatios,
        setIncludeIndex: generation.generation.core.setIncludeIndex,
        setOutputFormat: generation.generation.output.setFormat,
        setRandomStatsLoading: generation.random.diagnostics.setStatsLoading,
        setRandomStatsRows: generation.random.diagnostics.setStatsRows,
        setResultDensity: generation.result.draft.setResultDensity,
        setResultDisplayMode: generation.result.draft.setResultDisplayMode,
        setSelectedMixedGroupIds: generation.generation.source.setSelectedMixedGroupIds,
      },
      history: { setPageLoading: queries.history.page.setLoading },
      material: {
        setBulkInput: material.composer.setBulkInput,
        setPageLoading: queries.material.page.setLoading,
        setSelectedGroupId: core.setSelectedGroupId,
        setSelectedItemIds: material.batch.setSelectedItemIds,
      },
      quote: { setSelectedGroupId: quote.workspace.setSelectedQuoteGroupId },
      smartView: { setItems: generation.generation.source.setSmartViews },
    },
    state: {
      currentMaterialCount: queries.material.view.currentItems.length,
      data: core.data,
      selectedGroupId: core.selectedGroupId,
    },
  })
}

export type AppFoundationNavigationOptions = {
  appData: AppDataController
  background: Pick<BackgroundController, 'setLibraryOpen'>
  events: {
    openMaterialDetail: (item: MaterialItem) => void
    selectGroup: (groupId: number, options?: { syncGenerationSource?: boolean }) => Promise<boolean>
    selectQuoteGroup: (groupId: number | null) => void
    updateQuoteSpotlightPreference: (
      partial: Partial<Pick<QuoteSpotlightPreference, 'fixedQuoteId' | 'mode' | 'visibility'>>,
    ) => void
  }
  foundation: AppShellFoundation
  globalSearch: GlobalSearchController
  setNotice: Dispatch<SetStateAction<string>>
  state: WorkspaceDomains
}

/** 工作区导航只读取渲染快照；素材与语录动作通过事件期 closure 解开初始化环。 */
export function useAppFoundationNavigation({
  appData,
  background,
  events,
  foundation,
  globalSearch,
  setNotice,
  state,
}: AppFoundationNavigationOptions) {
  const { core, importsMemory, overlays, queries, quote } = state
  return useWorkspaceNavigationActions({
    globalSearch: {
      blurInput: () => foundation.refs.globalSearchInput.current?.blur(),
      focusInput: (options) => foundation.refs.globalSearchInput.current?.focus(options),
      query: globalSearch.query,
      result: globalSearch.result,
      setQuery: globalSearch.setQuery,
    },
    history: {
      setDateFilter: queries.history.setFilters.date,
      setFavoriteOnly: queries.history.setFilters.favoriteOnly,
      setGroupFilter: queries.history.setFilters.group,
      setSearchImmediate: queries.history.search.setImmediate,
    },
    imports: {
      openDocumentImport: () => foundation.controllers.documentImport.actions.open(),
      setTaskSearch: importsMemory.imports.setTaskSearch,
      setTasksSheetOpen: importsMemory.imports.setTasksSheetOpen,
    },
    materials: {
      currentItemCount: queries.material.view.currentItems.length,
      getBulkInputReloadGroup: () => appData.refs.bulkInputReloadGroupRef.current,
      groups: core.data?.groups ?? [],
      openDetail: events.openMaterialDetail,
      reloadPage: queries.material.page.reload,
      selectedGroupId: core.selectedGroupId,
      selectGroup: events.selectGroup,
      setBulkInputReloadGroup: (groupId) => setMutableValue(appData.refs.bulkInputReloadGroupRef, groupId),
      setLibraryTrigger: (trigger) => setMutableValue(foundation.refs.materialLibraryTrigger, trigger),
      setPageLoading: queries.material.page.setLoading,
      setSearchImmediate: queries.material.search.setImmediate,
      setSourceFilter: queries.material.setFilters.source,
      setCreatedWithinDays: queries.material.setFilters.createdWithinDays,
      setStatusFilter: queries.material.setFilters.status,
      setTagFilter: queries.material.setFilters.tag,
      setTypeFilter: queries.material.setFilters.type,
      setWeightFilter: queries.material.setFilters.weight,
      statusOk: Boolean(core.data?.status.ok),
    },
    overlays: {
      closeBackgroundLibrary: () => background.setLibraryOpen(false),
      closeCommandPalette: () => overlays.system.setCommandPaletteOpen(false),
      closeMemoryStudy: () => {
        importsMemory.memory.setActiveReview(null)
        importsMemory.memory.setReviewDetail(null)
        importsMemory.memory.setAnswerVisible(false)
        importsMemory.memory.setConfidence('')
        importsMemory.memory.setActiveFeedbackLoopId(null)
        importsMemory.memory.setStudyError('')
        setNotice('')
      },
      closeResultFullscreen: () => state.generation.result.setFullscreen(false),
      setMaterialLibraryOpen: overlays.material.setLibraryDialogOpen,
      requestHierarchyLibrary: (id) => overlays.material.setHierarchyLibraryRequest((current) => ({ id, version: (current?.version ?? 0) + 1 })),
    },
    quotes: {
      selectGroup: events.selectQuoteGroup,
      setCurrentQuoteId: quote.workspace.setCurrentQuoteId,
      setManagerOpen: quote.workspace.setQuoteManagerOpen,
      setSearchTerm: quote.workspace.setQuoteSearchTerm,
      setStatusFilter: quote.workspace.setQuoteStatusFilter,
      setTagFilter: quote.workspace.setQuoteTagFilter,
      updateSpotlightPreference: events.updateQuoteSpotlightPreference,
    },
    setNotice,
    settings: {
      setInitialLevel: overlays.system.setSettingsInitialLevel,
      setOpen: overlays.system.setSettingsOpen,
      setTagSearchTerm: overlays.system.setSystemTagSearchTerm,
    },
    workspace: {
      activeModule: core.activeWorkspaceModule,
      mobileView: overlays.navigation.mobileView,
      permissions: foundation.environment.workspacePermissions,
      rememberRecentOpen: foundation.experience.rememberRecentOpen,
      setMobileView: overlays.navigation.setMobileView,
      updateActiveModule: foundation.actions.updateActiveWorkspaceModule,
      viewportWidth: foundation.environment.viewportWidthBucket,
    },
  })
}