import { useEffect } from 'react'
import type { MaterialGroupDisplayConfig } from '../displayEngine'
import type { AppSettings } from './appSupport'
import type {
  useAppBackend,
  useFileBackend,
  useGenerationBackend,
  useImportBackend,
  useMaterialBackend,
  useQuoteBackend,
  useRandomSelectionBackend,
  useSmartViewBackend,
} from './backendHooks'
import type { AppDataController } from './useAppDataController'
import type { AppWorkspaceState } from './useAppWorkspaceState'
import type { useAutomationCenter } from './useAutomationCenter'
import type { useAppDialogController } from './useAppDialogController'
import type { WorkspaceModule } from './workspaceRegistry'
import { createComplexMaterialEditorActions } from './createComplexMaterialEditorActions'
import { createImportPreviewActions } from './createImportPreviewActions'
import { useCompletedImportSync } from './useCompletedImportSync'
import { useConfirmDialogKeyboard } from './useConfirmDialogKeyboard'
import { useImportSessionController } from './useImportSessionController'
import { useImportTaskCreation } from './useImportTaskCreation'
import { useMaterialComposerActions } from './useMaterialComposerActions'
import { useMaterialDetailActions } from './useMaterialDetailActions'
import { useMaterialItemActions } from './useMaterialItemActions'
import { useMaterialLibraryActions } from './useMaterialLibraryActions'
import { useQuoteDomainController } from './useQuoteDomainController'

type ComposerOptions = Parameters<typeof useMaterialComposerActions>[0]
type ComplexEditorOptions = Parameters<typeof createComplexMaterialEditorActions>[0]
type CompletedImportOptions = Parameters<typeof useCompletedImportSync>[0]
type ImportTaskOptions = Parameters<typeof useImportTaskCreation>[0]
type MaterialDetailOptions = Parameters<typeof useMaterialDetailActions>[0]

type MaterialDomainBackends = {
  app: ReturnType<typeof useAppBackend>
  file: ReturnType<typeof useFileBackend>
  generation: ReturnType<typeof useGenerationBackend>
  imports: ReturnType<typeof useImportBackend>
  material: ReturnType<typeof useMaterialBackend>
  quote: ReturnType<typeof useQuoteBackend>
  random: ReturnType<typeof useRandomSelectionBackend>
  smartView: ReturnType<typeof useSmartViewBackend>
}

type MaterialDomainRuntime = {
  automationCenter: ReturnType<typeof useAutomationCenter>
  busy: boolean
  copyText: (text?: string) => Promise<boolean>
  data: AppDataController
  dialog: ReturnType<typeof useAppDialogController>
  focusAfterStateUpdate: MaterialDetailOptions['runtime']['focusAfterStateUpdate']
  persistSettings: (partial: Partial<AppSettings>) => Promise<void>
  setNotice: (message: string) => void
  setUndoableBatchNotice: (message: string) => void
}

type MaterialDomainNavigation = {
  openDocumentImport: () => void
  openWorkspaceModule: MaterialDetailOptions['navigation']['openWorkspaceModule']
  updateActiveWorkspaceModule: (module: WorkspaceModule) => void
}

type MaterialDomainRefs = {
  composer: Pick<ComposerOptions['refs'], 'bulkTextarea' | 'complexImageInput' | 'complexTextarea'>
  editor: ComplexEditorOptions['refs']
  imports: {
    cancelRequested: ImportTaskOptions['cancelRequestedRef']
    currentSession: ImportTaskOptions['currentSessionRef']
    synchronizedCompleted: CompletedImportOptions['refs']['synchronizedImports']
  }
  materialDetail: MaterialDetailOptions['refs']
}

type MaterialDomainState = {
  activeGroupDisplayConfig: MaterialGroupDisplayConfig | null
  workspace: AppWorkspaceState['domains']
}

export type AppMaterialDomainControllerOptions = {
  backends: MaterialDomainBackends
  runtime: MaterialDomainRuntime
  navigation: MaterialDomainNavigation
  refs: MaterialDomainRefs
  state: MaterialDomainState
}

/**
 * 中文注释：统一编排语录、素材、导入与素材详情领域。
 * 语录导入和工作区导航均使用事件时回调，避免模块初始化的循环依赖。
 */
export function useAppMaterialDomainController({
  backends,
  runtime,
  navigation,
  refs,
  state,
}: AppMaterialDomainControllerOptions) {
  const workspace = state.workspace
  const core = workspace.core
  const queries = workspace.queries
  const overlays = workspace.overlays
  const importsMemory = workspace.importsMemory
  const quoteState = workspace.quote
  const materialState = workspace.material
  const generation = workspace.generation
  const materialQuery = queries.material
  const materialView = materialQuery.view
  const imports = importsMemory.imports
  const confirmation = overlays.confirmation
  const statusOk = core.data?.status.ok ?? false
  const dataRuntime = runtime.data

  const quotes = useQuoteDomainController({
    backend: { file: backends.file, quote: backends.quote },
    browserMode: dataRuntime.browserMode,
    data: core.data,
    materialGroupId: core.selectedGroupId,
    offlineEdits: dataRuntime.offlineEdits,
    preference: quoteState.preference,
    runtime: {
      applyData: dataRuntime.applyData,
      copyText: runtime.copyText,
      openImportPreview: async (target) => importPreviewActions.actions.openImportPreview(target),
      patchOfflineQuoteItem: dataRuntime.patchOfflineQuoteItem,
      requestConfirm: runtime.dialog.actions.requestConfirm,
      runAction: dataRuntime.runAction,
      setData: core.setData,
      setNotice: runtime.setNotice,
      setPreference: quoteState.setPreference,
    },
    state: quoteState.workspace,
  })

  const importPreviewActions = createImportPreviewActions({
    backend: {
      app: backends.app,
      file: backends.file,
      material: backends.material,
      quote: backends.quote,
    },
    navigation: { openDocumentImport: navigation.openDocumentImport },
    runtime: {
      applyData: dataRuntime.applyData,
      browserMode: dataRuntime.browserMode,
      runAction: dataRuntime.runAction,
      setNotice: runtime.setNotice,
    },
    selection: {
      currentItems: materialView.currentItems,
      quoteItemsForGroup: quotes.view.quoteItemsForGroup,
      selectedGroupId: core.selectedGroupId,
      selectedQuoteGroupId: quoteState.workspace.selectedQuoteGroupId,
    },
    setters: { setPreview: imports.setPreview },
    state: { preview: imports.preview },
  })

  const materialItemActions = useMaterialItemActions({
    applyData: dataRuntime.applyData,
    backend: backends.material,
    offlineEdits: dataRuntime.offlineEdits,
    patchOfflineMaterialItem: dataRuntime.patchOfflineMaterialItem,
    requestConfirm: runtime.dialog.actions.requestConfirm,
    runAction: dataRuntime.runAction,
    setNotice: runtime.setNotice,
    setUndoableBatchNotice: runtime.setUndoableBatchNotice,
    setters: {
      setBatchReplaceFind: materialState.batch.setBatchReplaceFind,
      setBatchReplaceValue: materialState.batch.setBatchReplaceValue,
      setBatchTagValue: materialState.batch.setBatchTagValue,
      setBatchWeightValue: materialState.batch.setBatchWeightValue,
      setEditingItemId: materialState.detail.setEditingItemId,
      setMaterialDetailViewer: overlays.material.setDetailViewer,
      setMoveNewGroupName: materialState.batch.setMoveNewGroupName,
      setPendingBatchDeleteIds: confirmation.setPendingBatchDeleteIds,
      setPendingClearGroup: confirmation.setPendingClearGroup,
      setSelectedItemIds: materialState.batch.setSelectedItemIds,
    },
    state: {
      batchReplaceFind: materialState.batch.batchReplaceFind,
      batchReplaceValue: materialState.batch.batchReplaceValue,
      batchTagValue: materialState.batch.batchTagValue,
      batchWeightValue: materialState.batch.batchWeightValue,
      browserMode: dataRuntime.browserMode,
      currentItems: materialView.currentItems,
      filteredItems: materialView.filteredItems,
      isOnline: dataRuntime.connectivity.isOnline,
      moveNewGroupName: materialState.batch.moveNewGroupName,
      moveTargetGroupId: materialState.batch.moveTargetGroupId,
      pendingBatchDeleteIds: confirmation.pendingBatchDeleteIds,
      pendingClearGroup: confirmation.pendingClearGroup,
      selectedGroup: materialView.selectedGroup,
      selectedGroupId: core.selectedGroupId,
      selectedItemIds: materialState.batch.selectedItemIds,
    },
  })

  const materialLibraryActions = useMaterialLibraryActions({
    applyData: dataRuntime.applyData,
    backend: backends.material,
    persistSettings: runtime.persistSettings,
    saveSettingsInOrder: dataRuntime.saveSettingsInOrder,
    quoteBackend: backends.quote,
    requestConfirm: runtime.dialog.actions.requestConfirm,
    runAction: dataRuntime.runAction,
    setNotice: runtime.setNotice,
    setters: {
      selectQuoteGroup: quotes.spotlight.selectGroup,
      setCustomFieldsDialogOpen: materialQuery.customFieldsDialog.setOpen,
      setGenerationSourceScope: generation.generation.source.setScope,
      setGroupDisplayConfigDraft: overlays.material.setDisplayConfigDraft,
      setMaterialLibraryDialogOpen: overlays.material.setLibraryDialogOpen,
      setMobileView: overlays.navigation.setMobileView,
      setPendingDeleteGroup: confirmation.setPendingDeleteGroup,
    },
    state: {
      activeGroupDisplayConfig: state.activeGroupDisplayConfig,
      autoDeduplicate: generation.generation.core.autoDeduplicate,
      data: core.data,
      materialLibraryGroups: core.data?.groups ?? [],
      generationSourceScope: generation.generation.source.scope,
      mergeTargetGroupId: materialState.batch.mergeTargetGroupId,
      pendingDeleteGroup: confirmation.pendingDeleteGroup,
      selectedGroup: materialView.selectedGroup,
    },
    statusOk,
    updateActiveWorkspaceModule: navigation.updateActiveWorkspaceModule,
  })

  useConfirmDialogKeyboard({
    active: Boolean(
      confirmation.action
      || confirmation.pendingDeleteGroup
      || confirmation.pendingBatchDeleteIds.length
      || confirmation.pendingClearGroup,
    ),
    busy: runtime.busy,
    onConfirm: () => {
      if (confirmation.action) return runtime.dialog.actions.confirmRequestedAction()
      if (confirmation.pendingDeleteGroup) return materialLibraryActions.confirmDeleteGroup()
      if (confirmation.pendingBatchDeleteIds.length) return materialItemActions.confirmBatchDeleteItems()
      if (confirmation.pendingClearGroup) return materialItemActions.confirmClearGroupItems()
    },
    onCancel: () => {
      confirmation.setPendingDeleteGroup(null)
      confirmation.setPendingBatchDeleteIds([])
      confirmation.setPendingClearGroup(null)
      runtime.dialog.actions.cancelRequestedAction()
    },
  })

  const importSessionController = useImportSessionController({
    applyData: dataRuntime.applyData,
    backend: backends.imports,
    documentImportOpen: materialState.composer.documentImportOpen,
    requestConfirm: runtime.dialog.actions.requestConfirm,
    runAction: dataRuntime.runAction,
    setNotice: runtime.setNotice,
    state: {
      cleanupScope: imports.cleanupScope,
      reportFilter: imports.reportFilter,
      reportSearch: imports.reportSearch,
      reportSession: imports.reportSession,
      sessions: imports.sessions,
      taskSearch: imports.taskSearch,
      tasksSheetOpen: imports.tasksSheetOpen,
      setReportSession: imports.setReportSession,
      setSessions: imports.setSessions,
    },
    statusOk,
  })

  const { saveComplexDraftEntries } = useImportTaskCreation({
    backend: backends.imports,
    cancelRequestedRef: refs.imports.cancelRequested,
    currentSessionRef: refs.imports.currentSession,
    refreshSessions: importSessionController.refreshSessions,
    runAction: dataRuntime.runAction,
    setNotice: runtime.setNotice,
    setSessions: imports.setSessions,
    setUploadProgress: imports.setUploadProgress,
  })

  const materialComposerActions = useMaterialComposerActions({
    autoDeduplicate: generation.generation.core.autoDeduplicate,
    backend: backends.material,
    library: {
      busy: runtime.busy,
      currentItems: materialView.currentItems,
      itemInventoryComplete: !core.data?.materialPage,
      selectedGroupId: core.selectedGroupId,
      statusOk,
    },
    offline: dataRuntime.offlineEdits,
    persistence: {
      applyData: dataRuntime.applyData,
      runAction: dataRuntime.runAction,
      saveComplexDraftEntries,
    },
    refs: {
      bulkInputSnapshot: dataRuntime.refs.bulkInputSnapshotRef,
      bulkTextarea: refs.composer.bulkTextarea,
      complexImageInput: refs.composer.complexImageInput,
      complexTextarea: refs.composer.complexTextarea,
    },
    setters: {
      setBulkInput: materialState.composer.setBulkInput,
      setComplexDrafts: materialState.composer.setComplexDrafts,
      setComplexImages: materialState.composer.setComplexImages,
      setComplexSeparator: materialState.composer.setComplexSeparator,
      setComplexSourceArtifact: materialState.composer.setComplexSourceArtifact,
      setComplexText: materialState.composer.setComplexText,
      setComplexTitle: materialState.composer.setComplexTitle,
      setExpandedComplexDraftIds: materialState.composer.setExpandedComplexDraftIds,
      setLastSave: generation.save.setLast,
      setMaterialInputMode: materialState.composer.setMaterialInputMode,
      setNotice: runtime.setNotice,
      setSmartSeparatorPreview: materialState.composer.setSmartSeparatorPreview,
      setSmartSeparatorSettings: materialState.composer.setSmartSeparatorSettings,
    },
    state: {
      bulkInput: materialState.composer.bulkInput,
      complexDrafts: materialState.composer.complexDrafts,
      complexImages: materialState.composer.complexImages,
      complexSeparator: materialState.composer.complexSeparator,
      complexSourceArtifact: materialState.composer.complexSourceArtifact,
      complexText: materialState.composer.complexText,
      complexTitle: materialState.composer.complexTitle,
      expandedComplexDraftIds: materialState.composer.expandedComplexDraftIds,
      lastSave: generation.save.last,
      smartSeparatorPreview: materialState.composer.smartSeparatorPreview,
      smartSeparatorSettings: materialState.composer.smartSeparatorSettings,
    },
    ui: { focusAfterStateUpdate: runtime.focusAfterStateUpdate },
  })

  useCompletedImportSync({
    appBackend: backends.app,
    automationCenter: runtime.automationCenter,
    browserMode: dataRuntime.browserMode,
    importSessions: imports.sessions,
    materialQueryPayload: materialQuery.payload,
    selectedGroupId: core.selectedGroupId,
    smartViewBackend: backends.smartView,
    statusOk,
    refs: {
      bulkInputGroup: dataRuntime.refs.bulkInputGroupRef,
      bulkInputSnapshot: dataRuntime.refs.bulkInputSnapshotRef,
      loadedMaterialQueryKey: dataRuntime.refs.loadedMaterialQueryKeyRef,
      synchronizedImports: refs.imports.synchronizedCompleted,
    },
    setters: {
      setBulkInput: materialState.composer.setBulkInput,
      setData: core.setData,
      setNotice: runtime.setNotice,
      setSelectedItemIds: materialState.batch.setSelectedItemIds,
      setSmartViews: generation.generation.source.setSmartViews,
    },
  })

  // 动作工厂跨渲染共用壳层请求代次，卸载也必须使迟到的详情和保存回调失效。
  useEffect(() => () => {
    refs.editor.request.current.controller?.abort()
    refs.editor.request.current.sequence += 1
  }, [refs.editor.request])
  const complexMaterialEditor = createComplexMaterialEditorActions({
    backend: backends.material,
    config: { autoDeduplicate: generation.generation.core.autoDeduplicate },
    persistence: { applyData: dataRuntime.applyData, runAction: dataRuntime.runAction },
    refs: refs.editor,
    setters: {
      setComplexEditorAssets: materialState.editor.setComplexEditorAssets,
      setComplexEditorEnabled: materialState.editor.setComplexEditorEnabled,
      setComplexEditorItem: materialState.editor.setComplexEditorItem,
      setComplexEditorLoading: materialState.editor.setComplexEditorLoading,
      setComplexEditorNewImages: materialState.editor.setComplexEditorNewImages,
      setComplexEditorText: materialState.editor.setComplexEditorText,
      setComplexEditorTitle: materialState.editor.setComplexEditorTitle,
      setComplexEditorWeight: materialState.editor.setComplexEditorWeight,
      setCustomFields: materialState.detail.setComplexEditorCustomFields,
      setIsDraggingEditorImages: materialState.editor.setIsDraggingEditorImages,
      setNotice: runtime.setNotice,
      setUploadProgress: imports.setUploadProgress,
    },
    state: {
      ...materialState.editor.complexEditorState,
      customFields: materialState.detail.complexEditorCustomFields,
    },
  })

  const materialDetailActions = useMaterialDetailActions({
    backend: {
      file: backends.file,
      generation: backends.generation,
      material: backends.material,
      random: backends.random,
    },
    editor: {
      openComplexMaterialEditor: complexMaterialEditor.actions.openComplexMaterialEditor,
      setEditingItemId: materialState.detail.setEditingItemId,
    },
    navigation: { openWorkspaceModule: navigation.openWorkspaceModule },
    refs: refs.materialDetail,
    runtime: {
      applyData: dataRuntime.applyData,
      browserMode: dataRuntime.browserMode,
      focusAfterStateUpdate: runtime.focusAfterStateUpdate,
      runAction: dataRuntime.runAction,
      requestConfirm: runtime.dialog.actions.requestConfirm,
      setNotice: runtime.setNotice,
    },
    setters: {
      dispatchVersion: materialState.detail.dispatchMaterialDetailVersion,
      setExpandedKeys: materialState.detail.setMaterialDetailExpandedKeys,
      setPendingLearningSource: overlays.material.setPendingLearningSource,
      setViewer: overlays.material.setDetailViewer,
    },
    state: {
      data: core.data,
      selectedGroupId: core.selectedGroupId,
      version: materialState.detail.materialDetailVersionState,
      viewer: overlays.material.detailViewer,
    },
  })

  return {
    complexMaterialEditor,
    importPreviewActions,
    importSessionController,
    materialComposerActions,
    materialDetailActions,
    materialItemActions,
    materialLibraryActions,
    quotes,
    saveComplexDraftEntries,
  }
}

export type AppMaterialDomainController = ReturnType<typeof useAppMaterialDomainController>
