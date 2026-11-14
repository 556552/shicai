import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { CustomFieldValue } from '../customFields'
import { documentOcrQualitySummaryText } from '../documentOcr'
import { uiAction } from '../ui/asyncAction'
import type {
  AppData,
  ConfirmAction,
  MaterialItem,
} from './appSupport'
import type { AppLibraryDialogsProps } from './appLibraryDialogs'
import type { MaterialDetailVersionState } from './appStateHelpers'
import type { AppOverlayState } from './useAppOverlayState'
import type { GenerationResultState } from './useGenerationResultState'
import type { ImportMemoryState } from './useImportMemoryState'
import type { QuoteDomainController } from './useQuoteDomainController'
import type { WorkspaceQueries } from './useWorkspaceQueries'
import type { createComplexMaterialEditorActions } from './createComplexMaterialEditorActions'
import type { useComplexEditorState, useMaterialComposerState } from './appStateHelpers'
import type { useImportSessionController } from './useImportSessionController'
import type { useMaterialDetailActions } from './useMaterialDetailActions'

type ComplexEditorActions = ReturnType<typeof createComplexMaterialEditorActions>
type ComplexEditorController = ReturnType<typeof useComplexEditorState>
type ImportSessionController = ReturnType<typeof useImportSessionController>
type MaterialComposerController = ReturnType<typeof useMaterialComposerState>
type MaterialDetailActions = ReturnType<typeof useMaterialDetailActions>
type ComplexEditorProps = AppLibraryDialogsProps['complexEditor']
type CustomFieldsProps = NonNullable<AppLibraryDialogsProps['customFields']>
type ImportTasksProps = NonNullable<AppLibraryDialogsProps['importTasks']>
type MaterialDetailProps = NonNullable<AppLibraryDialogsProps['materialDetail']>
type QuoteManagerProps = NonNullable<AppLibraryDialogsProps['quoteManager']>
type SeparatorPreviewProps = NonNullable<AppLibraryDialogsProps['separatorPreview']>
type AsyncCapable<Handler> = Handler extends (...args: infer Args) => unknown
  ? (...args: Args) => unknown
  : never

export type LibraryDialogsPresenterOptions = {
  common: {
    busy: boolean
    data: AppData | null
    statusOk: boolean
    generationEnabled?: boolean
  }
  controllers: {
    composer: MaterialComposerController
    editor: ComplexEditorController
    editorActions: ComplexEditorActions
    generation: GenerationResultState
    importMemory: ImportMemoryState
    importSessions: ImportSessionController
    materialDetail: MaterialDetailActions
    overlays: AppOverlayState
    queries: WorkspaceQueries
    quotes: QuoteDomainController
  }
  complexEditor: {
    customFields: Record<string, CustomFieldValue>
    onOpenImage: ComplexEditorProps['openImageViewer']
    requestConfirm: (action: ConfirmAction) => Promise<boolean>
    setCustomFields: Dispatch<SetStateAction<Record<string, CustomFieldValue>>>
    textSummary: ComplexEditorProps['complexEditorTextSummary']
  }
  customFields: {
    onExport: CustomFieldsProps['onExport']
    onImport: CustomFieldsProps['onImport']
    onSave: CustomFieldsProps['onSave']
  }
  importTasks: {
    onOpenDocumentImport: ImportTasksProps['onOpenDocumentImport']
    onOpenTargetGroup: AsyncCapable<NonNullable<ImportTasksProps['tasks']['onOpenTargetGroup']>>
  }
  materialDetail: {
    dialogRef: RefObject<HTMLDivElement | null>
    expandedKeys: MaterialDetailProps['expandedKeys']
    onCopyDisplay: AsyncCapable<NonNullable<MaterialDetailProps['onCopyDisplay']>>
    onCopyText: (text: string) => Promise<unknown>
    onOpenImage: MaterialDetailProps['onOpenImage']
    onOpenRandomGenerator?: MaterialDetailProps['onOpenRandomGenerator']
    onUpdateDiagnosticsVisible: (visible: boolean) => void
    onUpdateMeta: (
      item: MaterialItem,
      patch: Parameters<MaterialDetailProps['onUpdateMeta']>[0],
    ) => void | Promise<void>
    payload: MaterialDetailProps['payload']
    showDiagnostics: boolean
    displayConfig: MaterialDetailProps['displayConfig']
    displayConfigs: MaterialDetailProps['displayConfigs']
    version: MaterialDetailVersionState
  }
  quotes: {
    inputRef: QuoteManagerProps['quoteInputRef']
    loadPage: QuoteManagerProps['loadQuotePage']
  }
  separator: {
    onApply: SeparatorPreviewProps['onApply']
    onChange: SeparatorPreviewProps['onChange']
    onSaveSettings: SeparatorPreviewProps['onSaveSettings']
  }
}

/** 素材创作、导入任务与语录管理弹层的纯 presenter。 */
export function createLibraryDialogsProps({
  common,
  complexEditor,
  controllers,
  customFields,
  importTasks,
  materialDetail,
  quotes,
  separator,
}: LibraryDialogsPresenterOptions): AppLibraryDialogsProps {
  const composer = controllers.composer
  const editor = controllers.editor
  const editorActions = controllers.editorActions.actions
  const imports = controllers.importMemory.imports
  const importSessions = controllers.importSessions
  const materialOverlay = controllers.overlays.material
  const detailViewer = materialOverlay.detailViewer
  const queryMaterial = controllers.queries.material
  const quoteController = controllers.quotes
  const quoteState = quoteController.state
  const detailActions = controllers.materialDetail.actions
  const randomActions = controllers.materialDetail.materialSectionRandomActions
  const resultState = controllers.generation.result

  return {
    separatorPreview: composer.smartSeparatorPreview ? {
      preview: composer.smartSeparatorPreview,
      onApply: separator.onApply,
      onCancel: () => composer.setSmartSeparatorPreview(null),
      onChange: separator.onChange,
      onSaveSettings: separator.onSaveSettings,
    } : null,
    importReport: imports.reportSession ? {
      busy: common.busy,
      session: imports.reportSession,
      filter: imports.reportFilter,
      search: imports.reportSearch,
      items: importSessions.reportItems,
      counts: importSessions.reportCounts,
      ocrQualityText: importSessions.reportOcrQuality.ocrItems
        ? documentOcrQualitySummaryText(importSessions.reportOcrQuality)
        : '',
      onSearchChange: imports.setReportSearch,
      onFilterChange: imports.setReportFilter,
      onClose: () => imports.setReportSession(null),
      onRetryFailed: importSessions.retryFailedSession,
      onRetryItem: importSessions.retryItem,
      onExportJson: (session) => importSessions.exportSessionReport(session, 'json'),
      onExportCsv: (session, items) => importSessions.exportSessionReport(session, 'csv', items),
    } : null,
    customFields: queryMaterial.customFieldsDialog.open && queryMaterial.view.selectedGroup ? {
      group: queryMaterial.view.selectedGroup,
      groups: common.data?.groups ?? [],
      busy: common.busy,
      onClose: () => queryMaterial.customFieldsDialog.setOpen(false),
      onSave: customFields.onSave,
      onImport: customFields.onImport,
      onExport: customFields.onExport,
    } : null,
    materialDetail: detailViewer ? {
      viewer: detailViewer,
      payload: materialDetail.payload,
      dialogRef: materialDetail.dialogRef,
      mode: materialDetail.version.mode,
      generationEnabled: common.generationEnabled ?? true,
      versions: materialDetail.version.versions,
      selectedVersionId: materialDetail.version.selectedVersionId,
      versionsLoading: materialDetail.version.loading,
      versionsErrorMessage: materialDetail.version.errorMessage,
      restoringVersionId: materialDetail.version.restoringVersionId,
      displayDiagnosticsVisible: resultState.displayDiagnosticsVisible,
      showDiagnostics: materialDetail.showDiagnostics,
      displayConfig: materialDetail.displayConfig,
      displayConfigs: materialDetail.displayConfigs,
      expandedKeys: materialDetail.expandedKeys,
      onDialogKeyDown: detailActions.handleMaterialDetailKeyDown,
      onClose: detailActions.closeMaterialDetailViewer,
      onEdit: detailActions.editMaterialFromDetail,
      onStartLearning: detailActions.startLearningFromMaterial,
      onOpenLearningWorkspace: detailActions.openLearningWorkspace,
      onOpenRandomGenerator: materialDetail.onOpenRandomGenerator,
      onOpenRelatedMaterial: (item) => void detailActions.openMaterialDetailViewer(item, null, { preserveMode: true }),
      onUpdateMeta: (patch) => materialDetail.onUpdateMeta(detailViewer.item, patch),
      onRetry: detailActions.retryMaterialDetailViewer,
      onModeChange: detailActions.changeMaterialDetailMode,
      onReloadVersions: () => detailActions.loadMaterialDetailVersions(detailViewer.item.id),
      onSelectVersion: detailActions.selectMaterialVersion,
      onRestoreVersion: detailActions.restoreMaterialVersion,
      restoreVersionDisabledReason: detailActions.materialVersionRestoreDisabledReason,
      onToggleDiagnostics: () => materialDetail.onUpdateDiagnosticsVisible(!resultState.displayDiagnosticsVisible),
      onCopyText: async (text) => { await materialDetail.onCopyText(text) },
      onExportRandomFile: uiAction(randomActions.exportFile),
      onGenerateRandomServer: randomActions.generateServer,
      onSaveRandomHistory: randomActions.saveHistory,
      onCopyDisplay: uiAction(materialDetail.onCopyDisplay),
      onToggleExpanded: detailActions.toggleMaterialDetailExpanded,
      onOpenImage: materialDetail.onOpenImage,
      fieldSchema: common.data?.groups.find(
        (group) => group.id === detailViewer.item.groupId,
      )?.fieldSchema ?? { version: 1, fields: [] },
      groups: common.data?.groups ?? [],
    } : null,
    complexEditor: {
      addComplexEditorImages: editorActions.addComplexEditorImages,
      busy: common.busy,
      closeComplexMaterialEditor: editorActions.closeComplexMaterialEditor,
      complexEditorAssets: editor.complexEditorAssets,
      complexEditorEnabled: editor.complexEditorEnabled,
      complexEditorImageInputRef: controllers.editorActions.refs.imageInput,
      complexEditorItem: editor.complexEditorItem,
      complexEditorLoading: editor.complexEditorLoading,
      complexEditorNewImages: editor.complexEditorNewImages,
      complexEditorText: editor.complexEditorText,
      complexEditorTextAreaRef: controllers.editorActions.refs.textarea,
      complexEditorTextSummary: complexEditor.textSummary,
      complexEditorTitle: editor.complexEditorTitle,
      complexEditorWeight: editor.complexEditorWeight,
      complexEditorCustomFields: complexEditor.customFields,
      fieldSchema: common.data?.groups.find(
        (group) => group.id === editor.complexEditorItem?.groupId,
      )?.fieldSchema ?? { version: 1, fields: [] },
      handleComplexEditorPaste: editorActions.handleComplexEditorPaste,
      handleComplexEditorTextPaste: uiAction(editorActions.handleComplexEditorTextPaste),
      isDraggingEditorImages: editor.isDraggingEditorImages,
      moveComplexEditorAsset: editorActions.moveComplexEditorAsset,
      moveComplexEditorNewImage: editorActions.moveComplexEditorNewImage,
      openImageViewer: complexEditor.onOpenImage,
      requestConfirm: complexEditor.requestConfirm,
      saveComplexMaterialEditor: editorActions.saveComplexMaterialEditor,
      setComplexEditorAssets: editor.setComplexEditorAssets,
      setComplexEditorEnabled: editor.setComplexEditorEnabled,
      setComplexEditorNewImages: editor.setComplexEditorNewImages,
      setComplexEditorText: editor.setComplexEditorText,
      setComplexEditorTitle: editor.setComplexEditorTitle,
      setComplexEditorWeight: editor.setComplexEditorWeight,
      setComplexEditorCustomFields: complexEditor.setCustomFields,
      setIsDraggingEditorImages: editor.setIsDraggingEditorImages,
    },
    importTasks: imports.tasksSheetOpen ? {
      statusOk: common.statusOk,
      groupName: common.data?.groups.find((group) => group.id === common.data?.activeGroupId)?.name,
      tasks: {
        clockDriver: common.data?.dbConfig.driver ?? 'mysql',
        sessions: importSessions.visibleSessions,
        runningCount: importSessions.runningSessions.length,
        recentCount: importSessions.recentSessions.length,
        searchTerm: imports.taskSearch,
        cleanupScope: imports.cleanupScope,
        busy: common.busy,
        onSearchTermChange: imports.setTaskSearch,
        onCleanupScopeChange: imports.setCleanupScope,
        onCleanup: importSessions.cleanupSessions,
        onRefresh: () => void importSessions.refreshSessions(),
        onPriorityChange: uiAction(importSessions.updateSessionPriority),
        onResume: uiAction(importSessions.resumeSession),
        onPause: uiAction(importSessions.pauseSession),
        onCancel: uiAction(importSessions.cancelSession),
        onRetryFailed: uiAction(importSessions.retryFailedSession),
        onOpenReport: (session) => void importSessions.openSessionReport(session),
        onOpenTargetGroup: uiAction(importTasks.onOpenTargetGroup),
        onRollback: uiAction(importSessions.rollbackSession),
      },
      onClose: () => imports.setTasksSheetOpen(false),
      onOpenDocumentImport: importTasks.onOpenDocumentImport,
    } : null,
    quoteManager: quoteState.quoteManagerOpen ? {
      busy: common.busy,
      editingQuoteId: quoteState.editingQuoteId,
      editingQuoteValue: quoteState.editingQuoteValue,
      editingQuoteWeight: quoteState.editingQuoteWeight,
      groups: common.data?.quoteGroups ?? [],
      loadQuotePage: quotes.loadPage,
      newGroupName: quoteState.newQuoteGroupName,
      offlineQuoteEdits: quoteController.workspace.offlineQuoteEdits,
      quoteInput: quoteState.quoteInput,
      quoteInputRef: quotes.inputRef,
      quoteItemsForGroup: quoteController.view.quoteItemsForGroup,
      quoteSearchTerm: quoteState.quoteSearchTerm,
      quoteSortMode: quoteState.quoteSortMode,
      quoteStatusFilter: quoteState.quoteStatusFilter,
      quoteTagFilter: quoteState.quoteTagFilter,
      renameGroupId: quoteState.renamingQuoteGroupId,
      renameGroupValue: quoteState.renameQuoteGroupValue,
      selectedGroup: quoteController.view.selectedQuoteGroup,
      selectedGroupId: quoteState.selectedQuoteGroupId,
      catalogLoading: Boolean(common.data?.deferredResources?.includes('quotes')) && !(common.data?.quoteGroups?.length),
      onAddQuotes: quoteController.workspace.addQuotes,
      onCancelEditingQuote: () => quoteState.setEditingQuoteId(null),
      onCancelRenameGroup: () => quoteState.setRenamingQuoteGroupId(null),
      onClose: () => quoteState.setQuoteManagerOpen(false),
      onCreateGroup: quoteController.workspace.createQuoteGroup,
      onEditingQuoteValueChange: quoteState.setEditingQuoteValue,
      onEditingQuoteWeightChange: quoteState.setEditingQuoteWeight,
      onExportGroup: quoteController.workspace.exportQuoteGroup,
      onImportQuotes: quoteController.workspace.importQuotes,
      onNewGroupNameChange: quoteState.setNewQuoteGroupName,
      onQuoteInputChange: quoteState.setQuoteInput,
      onRefreshQuote: uiAction(quoteController.spotlight.refresh),
      onRenameGroup: quoteController.workspace.renameQuoteGroup,
      onRenameGroupValueChange: quoteState.setRenameQuoteGroupValue,
      onRequestDeleteGroup: quoteController.workspace.requestDeleteQuoteGroup,
      onRequestDeleteQuote: quoteController.workspace.requestDeleteQuoteItem,
      onResetFilters: () => {
        quoteState.setQuoteSearchTerm('')
        quoteState.setQuoteStatusFilter('all')
        quoteState.setQuoteTagFilter('')
      },
      onSaveEditingQuote: quoteController.workspace.saveEditingQuote,
      onSearchTermChange: quoteState.setQuoteSearchTerm,
      onSelectGroup: quoteController.spotlight.selectGroup,
      onSortModeChange: quoteState.setQuoteSortMode,
      onStartEditingQuote: quoteController.workspace.startEditQuote,
      onStartRenameGroup: (group) => {
        quoteState.setRenamingQuoteGroupId(group.id)
        quoteState.setRenameQuoteGroupValue(group.name)
      },
      onStatusFilterChange: quoteState.setQuoteStatusFilter,
      onTagFilterChange: quoteState.setQuoteTagFilter,
      onUpdateQuote: quoteController.workspace.updateQuoteItem,
    } : null,
  }
}
