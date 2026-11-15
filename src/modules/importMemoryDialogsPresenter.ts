import { canContainMaterialGroups } from '../../shared/materialHierarchy.mjs'
import { materialLibraryCountLabel } from './materialLibraryModes'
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
  const deleteCount = confirmationState.pendingBatchDeleteIds.length
  // 仅展示少量真实名称，长正文和批量选择不会撑破确认面板。
  const deleteNames = confirmationState.pendingBatchDeleteIds.slice(0, 3).map((id) => {
    const item = common.data?.items.find((entry) => entry.id === id)
    const name = item?.title?.trim() || item?.value.trim().split(/\r?\n/)[0] || `素材 #${id}`
    return `“${name.length > 24 ? `${name.slice(0, 24)}…` : name}”`
  }).join('和')
  const deleteScope = `${deleteNames}${deleteCount > 3 ? `等 ${deleteCount} 条素材` : ''}`
  const groupSummary = (group: MaterialGroup) => `${materialLibraryCountLabel(group)}${group.description?.trim() ? ` · ${group.description.trim()}` : ''}`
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
        dialogClassName: 'material-library-confirmation',
        eyebrow: '删除素材库',
        title: confirmationState.pendingDeleteGroup.name,
        details: [{ label: confirmationState.pendingDeleteGroup.name, value: groupSummary(confirmationState.pendingDeleteGroup) }],
        description: canContainMaterialGroups(confirmationState.pendingDeleteGroup)
          ? '该素材库、本库素材及全部下级素材库将整体移入回收站，请核对完整范围。'
          : '确认删除这个素材库？请核对名称与素材范围后继续。',
        confirmText: '删除',
        danger: true,
        busy: common.busy,
        onCancel: () => confirmationState.setPendingDeleteGroup(null),
        onConfirm: uiAction(confirmations.onDeleteGroup),
      } : null,
      batchDelete: confirmationState.pendingBatchDeleteIds.length ? {
        dialogClassName: 'material-recycle-confirmation',
        eyebrow: '移入回收站',
        title: '移入回收站',
        contentHeading: '移入回收站',
        notice: `将把${deleteScope}移入回收站，可在回收站恢复。`,
        description: '',
        confirmText: `移入回收站（${deleteCount}条）`,
        cancelText: '保留素材',
        danger: true,
        busy: common.busy,
        onCancel: () => confirmationState.setPendingBatchDeleteIds([]),
        onConfirm: uiAction(confirmations.onBatchDelete),
      } : null,
      clearGroup: confirmationState.pendingClearGroup ? {
        dialogClassName: 'material-library-confirmation',
        eyebrow: '清空当前素材库',
        title: confirmationState.pendingClearGroup.name,
        details: [{ label: confirmationState.pendingClearGroup.name, value: groupSummary(confirmationState.pendingClearGroup) }],
        description: '确认清空当前素材库中的全部素材？请核对素材库名称和作用范围。',
        confirmText: '清空',
        danger: true,
        busy: common.busy,
        onCancel: () => confirmationState.setPendingClearGroup(null),
        onConfirm: uiAction(confirmations.onClearGroup),
      } : null,
      requestedAction: confirmationState.action ? {
        dialogClassName: confirmationState.action.dialogClassName,
        metrics: confirmationState.action.metrics,
        details: confirmationState.action.details,
        notice: confirmationState.action.notice,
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