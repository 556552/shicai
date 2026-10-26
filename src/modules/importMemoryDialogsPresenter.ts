import { runUiAction, uiAction } from '../ui/asyncAction'
import type { AppData, MaterialGroup } from './appSupport'
import { DEFAULT_DOCUMENT_IMPORT_POLICY } from './appSupport'
import type { AppImportDialogsProps } from './appImportDialogs'
import type { AppMemoryDialogsProps } from './appMemoryDialogs'
import type { AppOverlayState } from './useAppOverlayState'
import type { GenerationResultState } from './useGenerationResultState'
import type { ImportMemoryState } from './useImportMemoryState'
import type { useFeedbackSystem } from './useFeedbackSystem'
import type { useMaterialComposerState } from './appStateHelpers'

type MaterialComposerController = ReturnType<typeof useMaterialComposerState>
type FeedbackController = ReturnType<typeof useFeedbackSystem>
type DocumentImportProps = NonNullable<AppImportDialogsProps['documentImport']>
type ImportPreviewProps = NonNullable<AppImportDialogsProps['importPreview']>
type MemoryStudyProps = NonNullable<AppMemoryDialogsProps['study']>['props']
type AsyncCapable<Handler> = Handler extends (...args: infer Args) => unknown
  ? (...args: Args) => unknown
  : never

export type ImportMemoryDialogsPresenterOptions = {
  common: {
    busy: boolean
    data: AppData | null
    onDeferredReady: () => void
    selectedGroup: MaterialGroup | null
    selectedGroupId: number | null
    statusOk: boolean
  }
  controllers: {
    feedback: Pick<FeedbackController, 'beginLearningReview'>
  }
  documentImport: {
    initialFile?: DocumentImportProps['initialFile']
    onAddDrafts: DocumentImportProps['onAddDrafts']
    onClose: DocumentImportProps['onClose']
    onNotice: DocumentImportProps['onNotice']
    onSaveDrafts: DocumentImportProps['onSaveDrafts']
  }
  importPreview: {
    onCancel: ImportPreviewProps['onCancel']
    onConfirm: () => void | Promise<void>
    onStrategyChange: ImportPreviewProps['onStrategyChange']
  }
  confirmations: {
    onBatchDelete: () => void | Promise<void>
    onClearGroup: () => void | Promise<void>
    onDeleteGroup: () => void | Promise<void>
    onRequestedActionCancel: () => void
    onRequestedActionConfirm: () => void | Promise<void>
  }
  memory: {
    display: Pick<MemoryStudyProps,
      | 'displayConfig'
      | 'displayConfigs'
      | 'showDiagnostics'
    >
    onCloseStudy: MemoryStudyProps['onClose']
    onCopyDisplay: AsyncCapable<NonNullable<MemoryStudyProps['onCopyDisplay']>>
    onFeedback: AsyncCapable<NonNullable<MemoryStudyProps['onFeedback']>>
    onMaster: MemoryStudyProps['onMaster']
    onOpenImage: MemoryStudyProps['onOpenImage']
    onRate: MemoryStudyProps['onRate']
    onResolveSnapshot: MemoryStudyProps['onResolveSnapshot']
    onSaveCardSelection: NonNullable<AppMemoryDialogsProps['cardManager']>['onSave']
    onSaveNote: MemoryStudyProps['onSaveNote']
    onToggleExpanded: MemoryStudyProps['onToggleExpanded']
  }
  state: {
    composer: MaterialComposerController
    generation: GenerationResultState
    importMemory: ImportMemoryState
    overlays: AppOverlayState
  }
}

export type ImportMemoryDialogsPresenter = {
  importDialogsProps: AppImportDialogsProps
  memoryDialogsProps: AppMemoryDialogsProps
}

/** 将导入、确认和学习弹层的可见性规则集中为纯视图模型。 */
export function createImportMemoryDialogsProps({
  common,
  confirmations,
  controllers,
  documentImport,
  importPreview,
  memory,
  state,
}: ImportMemoryDialogsPresenterOptions): ImportMemoryDialogsPresenter {
  const importState = state.importMemory.imports
  const memoryState = state.importMemory.memory
  const confirmationState = state.overlays.confirmation
  const materialOverlay = state.overlays.material
  const resultState = state.generation.result

  const importDialogsProps: AppImportDialogsProps = {
    onDeferredReady: common.onDeferredReady,
    documentImport: state.composer.documentImportOpen ? {
      disabled: !common.statusOk || common.busy,
      groups: common.data?.groups ?? [],
      groupName: common.selectedGroup?.name ?? null,
      importPolicy: common.data?.importPolicy ?? DEFAULT_DOCUMENT_IMPORT_POLICY,
      selectedGroupId: common.selectedGroupId,
      initialFile: documentImport.initialFile,
      onAddDrafts: documentImport.onAddDrafts,
      onClose: documentImport.onClose,
      onNotice: documentImport.onNotice,
      onSaveDrafts: documentImport.onSaveDrafts,
    } : null,
    importPreview: importState.preview ? {
      preview: importState.preview,
      busy: common.busy,
      onCancel: importPreview.onCancel,
      onStrategyChange: importPreview.onStrategyChange,
      onConfirm: () => runUiAction(importPreview.onConfirm),
    } : null,
    confirmations: {
      deleteGroup: confirmationState.pendingDeleteGroup ? {
        eyebrow: '删除素材库',
        title: confirmationState.pendingDeleteGroup.name,
        description: '删除后，该素材库下的素材会一起删除；已有历史记录会保留，但不再关联这个素材库。',
        confirmText: '确认删除',
        danger: true,
        busy: common.busy,
        onCancel: () => confirmationState.setPendingDeleteGroup(null),
        onConfirm: uiAction(confirmations.onDeleteGroup),
      } : null,
      batchDelete: confirmationState.pendingBatchDeleteIds.length ? {
        eyebrow: '批量删除素材',
        title: `已选 ${confirmationState.pendingBatchDeleteIds.length} 条素材`,
        description: '确认删除这些素材？删除后不会影响已有历史记录，但素材列表中将不再显示。',
        confirmText: '确认删除',
        danger: true,
        busy: common.busy,
        onCancel: () => confirmationState.setPendingBatchDeleteIds([]),
        onConfirm: uiAction(confirmations.onBatchDelete),
      } : null,
      clearGroup: confirmationState.pendingClearGroup ? {
        eyebrow: '清空素材库',
        title: confirmationState.pendingClearGroup.name,
        description: '确认清空当前素材库下的全部素材？已有历史记录会保留。',
        confirmText: '确认清空',
        danger: true,
        busy: common.busy,
        onCancel: () => confirmationState.setPendingClearGroup(null),
        onConfirm: uiAction(confirmations.onClearGroup),
      } : null,
      requestedAction: confirmationState.action ? {
        dialogClassName: confirmationState.action.dialogClassName,
        eyebrow: confirmationState.action.eyebrow,
        title: confirmationState.action.title,
        description: confirmationState.action.description,
        confirmText: confirmationState.action.confirmText,
        danger: confirmationState.action.danger,
        busy: common.busy,
        onCancel: confirmations.onRequestedActionCancel,
        onConfirm: uiAction(confirmations.onRequestedActionConfirm),
      } : null,
    },
    imageViewer: materialOverlay.imageViewer ? {
      viewer: materialOverlay.imageViewer,
      onClose: () => materialOverlay.setImageViewer(null),
      onMove: (index) => materialOverlay.setImageViewer((current) => current ? { ...current, index } : current),
    } : null,
  }

  const memoryDialogsProps: AppMemoryDialogsProps = {
    cardManager: memoryState.cardManager ? {
      candidates: memoryState.cardManager.candidates,
      busy: common.busy,
      onClose: () => memoryState.setCardManager(null),
      onSave: memory.onSaveCardSelection,
    } : null,
    study: memoryState.activeReview ? {
      key: memoryState.activeReview.id,
      props: {
        review: memoryState.activeReview,
        detail: memoryState.reviewDetail,
        busy: common.busy,
        answerVisible: memoryState.answerVisible,
        confidence: memoryState.confidence,
        studyError: memoryState.studyError,
        noteDraft: memoryState.noteDraft,
        density: resultState.draft.resultDensity,
        displayMode: resultState.draft.resultDisplayMode,
        expandedKeys: resultState.expandedKeys,
        ...memory.display,
        onClose: memory.onCloseStudy,
        onConfidenceChange: memoryState.setConfidence,
        onNoteDraftChange: memoryState.setNoteDraft,
        onSaveNote: memory.onSaveNote,
        onShowAnswer: () => {
          if (
            memoryState.confidence
            && memoryState.activeReview
            && !memoryState.activeFeedbackLoopId
          ) {
            memoryState.setActiveFeedbackLoopId(
              controllers.feedback.beginLearningReview(
                memoryState.activeReview.id,
                memoryState.confidence,
              ),
            )
          }
          memoryState.setAnswerVisible(true)
          memoryState.setStudyError('')
        },
        onRate: memory.onRate,
        onMaster: memory.onMaster,
        onResolveSnapshot: memory.onResolveSnapshot,
        onFeedback: uiAction(memory.onFeedback),
        onCopyDisplay: uiAction(memory.onCopyDisplay),
        onToggleExpanded: memory.onToggleExpanded,
        onOpenImage: memory.onOpenImage,
      },
    } : null,
    timeline: memoryState.timeline.length ? {
      title: memoryState.timelineTitle,
      reviews: memoryState.timeline,
      onClose: () => {
        memoryState.setTimeline([])
        memoryState.setTimelineTitle('')
      },
    } : null,
  }

  return { importDialogsProps, memoryDialogsProps }
}