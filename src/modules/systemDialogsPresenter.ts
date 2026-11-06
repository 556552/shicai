import type { Dispatch, SetStateAction } from 'react'
import { uiAction } from '../ui/asyncAction'
import type {
  AppData,
  DataDiagnostics,
  DbConfig,
  MediaConsistencyReport,
  OperationJournalEntry,
  RecycleEntry,
  ServerOpsStatus,
} from './appSupport'
import type { AppSystemDialogsProps } from './appSystemDialogs'
import type { AppDataController } from './useAppDataController'
import type { AppOverlayState } from './useAppOverlayState'
import type { GenerationResultState } from './useGenerationResultState'
import type { useAutomationCenter } from './useAutomationCenter'
import type { useBackgroundLibrary } from './useBackgroundLibrary'
import type { useConfigTemplateCenter } from './useConfigTemplateCenter'
import type { useFeedbackSystem } from './useFeedbackSystem'

type AutomationCenter = ReturnType<typeof useAutomationCenter>
type BackgroundController = ReturnType<typeof useBackgroundLibrary>
type ConfigTemplateCenter = ReturnType<typeof useConfigTemplateCenter>
type FeedbackController = ReturnType<typeof useFeedbackSystem>
type FeedbackCenterProps = NonNullable<AppSystemDialogsProps['feedbackCenter']>
type ResultFullscreenProps = NonNullable<AppSystemDialogsProps['resultFullscreen']>
type SystemSettingsProps = NonNullable<AppSystemDialogsProps['systemSettings']>
type AsyncCapable<Handler> = Handler extends (...args: infer Args) => unknown
  ? (...args: Args) => unknown
  : never

type SystemSettingsActionBindings = {
  access: {
    loadAudit: SystemSettingsProps['onLoadAccessAudit']
    revokeSessions: SystemSettingsProps['onRevokeAccessSessions']
    saveMode: SystemSettingsProps['onSaveAccessMode']
  }
  backup: {
    exportBackup: SystemSettingsProps['onExportBackup']
    importBackup: SystemSettingsProps['onImportBackup']
  }
  database: {
    initialize: SystemSettingsProps['onInitializeDb']
    setConfig: Dispatch<SetStateAction<DbConfig>>
    test: SystemSettingsProps['onTestDb']
  }
  governance: {
    exportDiagnosticBundle: SystemSettingsProps['onExportDiagnosticBundle']
    filterOperationJournal: SystemSettingsProps['onFilterOperationJournal']
    refresh: SystemSettingsProps['onRefreshGovernance']
    refreshOpsStatus: SystemSettingsProps['onRefreshOpsStatus']
    restoreRecycleEntry: SystemSettingsProps['onRestoreRecycleEntry']
    runDataDiagnostics: SystemSettingsProps['onRunDataDiagnostics']
    runMediaConsistencyCheck: SystemSettingsProps['onRunMediaConsistencyCheck']
    undoOperationEntry: SystemSettingsProps['onUndoOperationEntry']
  }
  openCapabilities: {
    copyText: SystemSettingsProps['onCopyOpenCapabilityText']
    exportCapability: SystemSettingsProps['onExportOpenCapability']
    importCapability: SystemSettingsProps['onImportOpenCapability']
    issueApiToken: SystemSettingsProps['onIssueOpenApiToken']
    saveSettings: SystemSettingsProps['onSaveOpenCapabilitySettings']
    testWebhook: SystemSettingsProps['onTestOpenWebhook']
  }
  preferences: {
    moveWorkspaceModule: SystemSettingsProps['onMoveWorkspaceModule']
    reorderWorkspaceModule: SystemSettingsProps['onReorderWorkspaceModule']
    resetWorkspaceModuleOrder: SystemSettingsProps['onResetWorkspaceModuleOrder']
    themeModeChange: SystemSettingsProps['onThemeModeChange']
  }
  tags: {
    applyAutoRules: SystemSettingsProps['onApplyAutoTagRules']
    cleanupUnused: SystemSettingsProps['onCleanupUnusedTags']
    deleteAutoRule: SystemSettingsProps['onDeleteAutoTagRule']
    deleteTag: SystemSettingsProps['onDeleteTag']
    listAutoRules: SystemSettingsProps['onListAutoTagRules']
    loadCenter: SystemSettingsProps['onLoadTagCenter']
    loadSuggestions: SystemSettingsProps['onLoadTagSuggestions']
    merge: SystemSettingsProps['onMergeTags']
    rename: SystemSettingsProps['onRenameTag']
    saveAutoRule: SystemSettingsProps['onSaveAutoTagRule']
    updateMeta: SystemSettingsProps['onUpdateTagMeta']
  }
  templates: {
    deleteTemplate: SystemSettingsProps['onDeleteConfigTemplate']
  }
}

export type SystemDialogsPresenterOptions = {
  actions: SystemSettingsActionBindings
  commandPalette: {
    commands: NonNullable<AppSystemDialogsProps['commandPalette']>['commands']
    onSearch: NonNullable<AppSystemDialogsProps['commandPalette']>['onSearch']
  }
  common: {
    browserAddress: string
    browserMode: boolean
    busy: boolean
    data: AppData | null
    onDeferredReady: () => void
    onNotice: (message: string) => void
    selectedGroupId: number | null
    statusOk: boolean
  }
  controllers: {
    automation: AutomationCenter
    background: BackgroundController
    data: AppDataController
    feedback: FeedbackController
    generation: GenerationResultState
    overlays: AppOverlayState
    templates: ConfigTemplateCenter
  }
  feedback: {
    assess: FeedbackCenterProps['onAssess']
    checkIn: FeedbackCenterProps['onCheckIn']
    clear: () => void | Promise<void>
    exportData: (password?: string) => void | Promise<void>
    followAction: FeedbackCenterProps['onAction']
    openHistory: FeedbackCenterProps['onOpenHistory']
    reflect: FeedbackCenterProps['onReflect']
  }
  result: {
    actions: {
      copy: AsyncCapable<NonNullable<ResultFullscreenProps['onCopy']>>
      copyDisplay: AsyncCapable<NonNullable<ResultFullscreenProps['onCopyDisplay']>>
      export: AsyncCapable<NonNullable<ResultFullscreenProps['onExport']>>
      feedback: AsyncCapable<NonNullable<ResultFullscreenProps['onFeedback']>>
      loadMore: ResultFullscreenProps['onLoadMore']
      openImage: ResultFullscreenProps['onOpenImage']
      toggleExpanded: ResultFullscreenProps['onToggleExpanded']
      updateDensity: ResultFullscreenProps['onDensityChange']
      updateDiagnosticsVisible: (visible: boolean) => void
      updateDisplayMode: ResultFullscreenProps['onDisplayModeChange']
    }
    view: Pick<ResultFullscreenProps,
      | 'activeDisplayConfig'
      | 'diagnosticsVisible'
      | 'fallbackItems'
      | 'groupDisplayConfigs'
      | 'hasStructuredResult'
      | 'hiddenResultCount'
      | 'resultPageSize'
    >
  }
  settings: {
    close: SystemSettingsProps['onClose']
    dbConfig: DbConfig
    dataDiagnostics: DataDiagnostics | null
    mediaConsistencyReport: MediaConsistencyReport | null
    operationJournal: OperationJournalEntry[]
    opsStatus: ServerOpsStatus | null
    recycleBin: RecycleEntry[]
    themeMode: SystemSettingsProps['themeMode']
    workspaceModuleOrder: SystemSettingsProps['workspaceModuleOrder']
  }
}

/** 系统级弹层只接收领域 controller 和少量已计算展示值。 */
export function createSystemDialogsProps({
  actions,
  commandPalette,
  common,
  controllers,
  feedback,
  result,
  settings,
}: SystemDialogsPresenterOptions): AppSystemDialogsProps {
  const overlay = controllers.overlays
  const background = controllers.background
  const feedbackController = controllers.feedback
  const resultState = controllers.generation.result
  const systemOverlay = overlay.system
  const openCapabilities = overlay.openCapabilities
  const offlineEdits = controllers.data.offlineEdits

  return {
    onDeferredReady: common.onDeferredReady,
    conflictCenter: systemOverlay.conflictCenterOpen ? {
      isOnline: controllers.data.connectivity.isOnline,
      paused: offlineEdits.paused,
      queue: offlineEdits.queue,
      syncing: offlineEdits.syncing,
      onClose: () => systemOverlay.setConflictCenterOpen(false),
      onDiscard: offlineEdits.discardEntries,
      onPausedChange: offlineEdits.setPaused,
      onRetry: offlineEdits.retryEntries,
    } : null,
    commandPalette: systemOverlay.commandPaletteOpen ? {
      commands: commandPalette.commands,
      onClose: () => systemOverlay.setCommandPaletteOpen(false),
      onSearch: commandPalette.onSearch,
    } : null,
    widgetPreview: systemOverlay.widgetPreviewOpen ? {
      open: systemOverlay.widgetPreviewOpen,
      onClose: () => systemOverlay.setWidgetPreviewOpen(false),
    } : null,
    feedbackCenter: systemOverlay.feedbackCenterOpen ? {
      events: feedbackController.events,
      insights: feedbackController.insights,
      pending: feedbackController.pending,
      settings: feedbackController.settings,
      summary: feedbackController.summary,
      onAction: feedback.followAction,
      onAssess: feedback.assess,
      onBeginTraining: feedbackController.beginFeedbackTraining,
      onCaptureTrainingSignal: feedbackController.captureFeedbackTrainingSignal,
      onCheckIn: feedback.checkIn,
      onClear: () => { void feedback.clear() },
      onClose: () => systemOverlay.setFeedbackCenterOpen(false),
      onDeleteTraining: feedbackController.deleteFeedbackTraining,
      onEnableTrainingReminders: feedbackController.enableFeedbackTrainingReminders,
      onExport: feedback.exportData,
      onImport: feedbackController.importPayload,
      onOpenHistory: feedback.openHistory,
      onRateTrainingExperience: feedbackController.rateFeedbackTrainingExperience,
      onRecordTrainingAdjustment: feedbackController.recordFeedbackTrainingAdjustment,
      onRecordTrainingCalibration: feedbackController.recordFeedbackTrainingCalibration,
      onRecordTrainingOutcome: feedbackController.recordFeedbackTrainingOutcome,
      onRecordTrainingStageDisposition: feedbackController.recordFeedbackTrainingStageDisposition,
      onReflect: feedback.reflect,
      onReviseTraining: feedbackController.reviseFeedbackTraining,
      onSetTrainingStrategy: feedbackController.setFeedbackTrainingStrategy,
      onSettingsChange: (patch) => feedbackController.updateSettings(patch),
      onVerifyTraining: feedbackController.verifyFeedbackTraining,
    } : null,
    systemSettings: systemOverlay.settingsOpen ? {
      busy: common.busy,
      statusOk: common.statusOk,
      browserMode: common.browserMode,
      browserAddress: common.browserAddress,
      dbConfig: settings.dbConfig,
      opsStatus: settings.opsStatus,
      recycleBin: settings.recycleBin,
      operationJournal: settings.operationJournal,
      mediaConsistencyReport: settings.mediaConsistencyReport,
      dataDiagnostics: settings.dataDiagnostics,
      tagStats: common.data?.tagStats ?? [],
      groups: common.data?.groups ?? [],
      selectedGroupId: common.selectedGroupId,
      configTemplates: controllers.templates.templates,
      activeTemplateType: controllers.templates.activeType,
      automationTasks: controllers.automation.tasks,
      openApiToken: openCapabilities.apiToken,
      openBookmarkToken: openCapabilities.bookmarkToken,
      openCapabilitySettings: openCapabilities.settings,
      memoryDueCount: common.data?.memory.dueReviews.length ?? 0,
      themeMode: settings.themeMode,
      workspaceModuleOrder: settings.workspaceModuleOrder,
      personalization: {
        assets: background.assets,
        busy: common.busy,
        current: background.fullscreenBackground,
        enabledCount: background.enabledCount,
        loading: background.loading,
        loadError: background.loadError,
        motionEnabled: background.motionEnabled,
        selectionMode: background.selectionMode,
        onMotionChange: background.updateMotion,
        onRandom: uiAction(() => background.pick(true)),
        statusOk: common.statusOk,
        summary: background.summary,
        totalCount: background.totalCount,
        weightTotal: background.weightTotal,
        onLoad: () => void background.loadAssets(),
        onManage: background.openLibrary,
        onSelectDetail: background.setDetailAsset,
      },
      initialSettingsLevel: systemOverlay.systemTagSearchTerm ? 'advanced' : systemOverlay.settingsInitialLevel,
      initialTagSearch: systemOverlay.systemTagSearchTerm,
      onClose: settings.close,
      onSettingsLevelChange: systemOverlay.setSettingsPanelLevel,
      onThemeModeChange: actions.preferences.themeModeChange,
      onMoveWorkspaceModule: actions.preferences.moveWorkspaceModule,
      onReorderWorkspaceModule: actions.preferences.reorderWorkspaceModule,
      onResetWorkspaceModuleOrder: actions.preferences.resetWorkspaceModuleOrder,
      onDbConfigChange: (patch) => actions.database.setConfig((current) => ({ ...current, ...patch })),
      onTestDb: actions.database.test,
      onInitializeDb: actions.database.initialize,
      onApplyAutoTagRules: actions.tags.applyAutoRules,
      onCleanupUnusedTags: actions.tags.cleanupUnused,
      onDeleteAutoTagRule: actions.tags.deleteAutoRule,
      onLoadTagCenter: actions.tags.loadCenter,
      onLoadTagSuggestions: actions.tags.loadSuggestions,
      onListAutoTagRules: actions.tags.listAutoRules,
      onRenameTag: actions.tags.rename,
      onMergeTags: actions.tags.merge,
      onDeleteTag: actions.tags.deleteTag,
      onSaveAutoTagRule: actions.tags.saveAutoRule,
      onUpdateTagMeta: actions.tags.updateMeta,
      onApplyConfigTemplate: controllers.templates.apply,
      onApplyScenePackage: controllers.templates.applyScenePackage,
      onCopyConfigTemplate: controllers.templates.copy,
      onDeleteConfigTemplate: actions.templates.deleteTemplate,
      onRefreshConfigTemplates: () => void controllers.templates.refresh(),
      onSaveCurrentConfigTemplate: controllers.templates.saveCurrent,
      onSaveScenePackage: controllers.templates.saveScenePackage,
      onTemplateTypeChange: controllers.templates.setActiveType,
      onUpdateAutomationTask: controllers.automation.updateTask,
      onRunAutomationTask: controllers.automation.runNow,
      onCopyOpenCapabilityText: actions.openCapabilities.copyText,
      onExportOpenCapability: actions.openCapabilities.exportCapability,
      onImportOpenCapability: actions.openCapabilities.importCapability,
      onIssueOpenApiToken: actions.openCapabilities.issueApiToken,
      onSaveOpenCapabilitySettings: actions.openCapabilities.saveSettings,
      onOpenCapabilitySettingsChange: openCapabilities.setSettings,
      onTestOpenWebhook: actions.openCapabilities.testWebhook,
      onExportBackup: actions.backup.exportBackup,
      onImportBackup: actions.backup.importBackup,
      onManagedBackupRestored: async (restored) => {
        controllers.data.applyData(restored.data)
        await background.refreshAfterRestore()
        common.onNotice(restored.message)
      },
      onExportDiagnosticBundle: actions.governance.exportDiagnosticBundle,
      onRefreshOpsStatus: actions.governance.refreshOpsStatus,
      onRefreshGovernance: actions.governance.refresh,
      onRunDataDiagnostics: actions.governance.runDataDiagnostics,
      onRunMediaConsistencyCheck: actions.governance.runMediaConsistencyCheck,
      onRestoreRecycleEntry: actions.governance.restoreRecycleEntry,
      onUndoOperationEntry: actions.governance.undoOperationEntry,
      onFilterOperationJournal: actions.governance.filterOperationJournal,
      onLoadAccessAudit: actions.access.loadAudit,
      onRevokeAccessSessions: actions.access.revokeSessions,
      onSaveAccessMode: actions.access.saveMode,
    } : null,
    resultFullscreen: resultState.fullscreen ? {
      activeDisplayConfig: result.view.activeDisplayConfig,
      background: background.fullscreenBackground,
      backgroundClassName: background.className,
      backgroundLoading: background.loading,
      backgroundMotionActive: background.motionActive,
      backgroundProfile: background.renderProfile,
      backgroundQuality: background.quality,
      backgroundStyle: background.style,
      backgroundFallbackGradient: background.fallbackGradient,
      backgroundViewportFallback: background.viewportFallback,
      density: resultState.draft.resultDensity,
      diagnosticsVisible: result.view.diagnosticsVisible,
      displayMode: resultState.draft.resultDisplayMode,
      expandedKeys: resultState.expandedKeys,
      fallbackItems: result.view.fallbackItems,
      groupDisplayConfigs: result.view.groupDisplayConfigs,
      sourceGroupNames: new Map(common.data?.groups.map((group) => [group.id, group.name]) ?? []),
      hasStructuredResult: result.view.hasStructuredResult,
      hiddenResultCount: result.view.hiddenResultCount,
      mediaAssets: resultState.draft.resultMediaAssets,
      mediaPayload: resultState.draft.resultMediaPayload,
      resultCount: resultState.draft.resultCount,
      resultPageSize: result.view.resultPageSize,
      resultText: resultState.draft.resultText,
      statusOk: common.statusOk,
      visibleLimit: resultState.draft.resultMediaVisibleLimit,
      onClose: () => {
        background.setLibraryOpen(false)
        resultState.setFullscreen(false)
      },
      onCopy: uiAction(() => result.actions.copy()),
      onCopyDisplay: uiAction(result.actions.copyDisplay),
      onDensityChange: result.actions.updateDensity,
      onDiagnosticsToggle: () => result.actions.updateDiagnosticsVisible(!resultState.displayDiagnosticsVisible),
      onDisplayModeChange: result.actions.updateDisplayMode,
      onExport: uiAction(result.actions.export),
      onFeedback: resultState.draft.resultSource?.temporary ? undefined : uiAction(result.actions.feedback),
      onLoadMore: result.actions.loadMore,
      onOpenBackgroundLibrary: background.openLibrary,
      onOpenImage: result.actions.openImage,
      onPickBackground: uiAction(() => background.pick(true)),
      onToggleExpanded: result.actions.toggleExpanded,
      onToggleMotion: () => background.updateMotion(!background.motionEnabled),
    } : null,
    backgroundLibrary: background.libraryOpen ? {
      assets: background.assets,
      page: background.page,
      summary: background.summary,
      query: background.query,
      selectedId: background.fullscreenBackground?.id ?? null,
      loading: background.loading,
      loadError: background.loadError,
      uploading: background.uploading,
      onClose: () => background.setLibraryOpen(false),
      onRefresh: uiAction(() => background.loadAssets()),
      onQueryChange: background.updateQuery,
      onLoadMore: background.loadMore,
      onUpload: uiAction(background.uploadFiles),
      onSelect: (asset) => {
        background.selectBackground(asset)
        background.setLibraryOpen(false)
      },
      onViewDetail: (asset) => background.setDetailAsset(asset),
      onUpdate: uiAction(background.updateAsset),
      onDelete: background.deleteAsset,
    } : null,
    backgroundDetail: background.detailAsset ? {
      asset: background.detailAsset,
      selected: background.selectionMode === 'fixed' && background.fullscreenBackground?.id === background.detailAsset.id,
      onClose: () => background.setDetailAsset(null),
      onSelect: (asset) => {
        background.selectBackground(asset)
        background.setDetailAsset(asset)
      },
    } : null,
  }
}