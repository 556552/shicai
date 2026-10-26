import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useReducer,
  useRef,
} from 'react'
import { createImageViewerState } from '../imageViewerNavigation'
import type { ImageViewerState, PreviewImage } from '../resultTypes'
import { dismissOverlayElement } from '../ui/useDismissTransition'
import type { SourceArtifactDraft } from '../sourceArtifact'
import {
  errorMessage,
  type ComplexMaterialDraft,
  type ConfirmAction,
  type MaterialInputMode,
} from './appSupport'
import { useDialogA11y } from './dialogA11y'
import { performSensoryFeedback } from './sensoryFeedback'
import { useDelayedRefreshKey, useStableEvent } from './useAppEnvironment'

type MaterialLibraryDialogControls = {
  busy: boolean
  setEditingItemId: Dispatch<SetStateAction<number | null>>
  setOpen: Dispatch<SetStateAction<boolean>>
  setSelectedItemIds: Dispatch<SetStateAction<Set<number>>>
  setMoveTargetGroupId: Dispatch<SetStateAction<number | null>>
  composer: {
    setComplexDrafts: Dispatch<SetStateAction<ComplexMaterialDraft[]>>
    setComplexImages: Dispatch<SetStateAction<File[]>>
    setComplexSourceArtifact: Dispatch<SetStateAction<SourceArtifactDraft | null>>
    setComplexText: Dispatch<SetStateAction<string>>
    setComplexTitle: Dispatch<SetStateAction<string>>
    setExpandedComplexDraftIds: Dispatch<SetStateAction<Set<string>>>
    setInputMode: Dispatch<SetStateAction<MaterialInputMode>>
    setIsDraggingImages: Dispatch<SetStateAction<boolean>>
  }
  setBatchTagValue: (value: string) => void
}

type AppDialogClosers = {
  background: {
    closeDetail: () => void
    closeLibrary: () => void
    getLibraryTrigger: () => HTMLElement | null
  }
  documentImport: {
    close: () => void
    resolveRestoreFocusTarget: () => HTMLElement | null | undefined
  }
  imports: {
    closePreview: () => void
    closeReport: () => void
    closeTasks: () => void
  }
  material: {
    closeDetail: () => void
    closeEditor: () => void
  }
  memory: {
    closeCardManager: () => void
    closeStudy: () => void
    closeTimeline: () => void
  }
  overlays: {
    closeCommandPalette: () => void
    closeConflictCenter: () => void
    closeCustomFields: () => void
    closeFeedbackCenter: () => void
    closeWidgetPreview: () => void
  }
  quote: {
    cancelEditing: () => void
    closeManager: () => void
  }
  result: {
    closeFullscreen: () => void
  }
  separator: {
    closePreview: () => void
  }
  settings: {
    close: () => void
    getTrigger: () => HTMLElement | null
  }
}

type ConfirmationControls = {
  action: ConfirmAction | null
  clearPendingBatchDelete: () => void
  clearPendingGroupDelete: () => void
  clearPendingGroupItems: () => void
  hasPendingGroupDelete: boolean
  hasPendingGroupItems: boolean
  pendingBatchDeleteCount: number
  setAction: Dispatch<SetStateAction<ConfirmAction | null>>
}

export type UseAppDialogControllerOptions = {
  a11y: {
    contentRefreshDelay?: number
    rootSelectors?: string[]
    stateKey: string
  }
  closers: AppDialogClosers
  confirmation: ConfirmationControls
  imageViewer: {
    setViewer: Dispatch<SetStateAction<ImageViewerState | null>>
  }
  materialLibrary: MaterialLibraryDialogControls
  refs: {
    materialLibraryTrigger: RefObject<HTMLElement | null>
  }
  runtime: {
    setNotice: (message: string) => void
  }
  save: {
    requestCancellation: () => void
  }
}

/** 统一编排应用级弹层的关闭顺序、焦点恢复、确认任务和无障碍陷阱。 */
export function useAppDialogController({
  a11y,
  closers,
  confirmation,
  imageViewer,
  materialLibrary,
  refs,
  runtime,
  save,
}: UseAppDialogControllerOptions) {
  const [dialogContentKey, refreshDialogContentKey] = useReducer((key: number) => key + 1, 0)
  const confirmActionResolveRef = useRef<((confirmed: boolean) => void) | null>(null)
  const dialogA11yRefreshKey = useDelayedRefreshKey(a11y.stateKey, a11y.contentRefreshDelay)

  const closeMaterialLibraryDialog = useStableEvent(() => {
    if (materialLibrary.busy) return
    materialLibrary.setOpen(false)
    materialLibrary.setSelectedItemIds(new Set())
    materialLibrary.setEditingItemId(null)
    materialLibrary.setMoveTargetGroupId(null)
    materialLibrary.setBatchTagValue('')
    materialLibrary.composer.setInputMode('lines')
    materialLibrary.composer.setComplexTitle('')
    materialLibrary.composer.setComplexText('')
    materialLibrary.composer.setComplexSourceArtifact(null)
    materialLibrary.composer.setComplexImages([])
    materialLibrary.composer.setComplexDrafts([])
    materialLibrary.composer.setExpandedComplexDraftIds(new Set())
    materialLibrary.composer.setIsDraggingImages(false)
  })

  const cancelRequestedAction = useStableEvent(() => {
    confirmation.setAction(null)
    confirmActionResolveRef.current?.(false)
    confirmActionResolveRef.current = null
  })

  const resolveDialogRestoreFocusTarget = useStableEvent((root: HTMLElement, previousActive: HTMLElement | null) => {
    if (root.classList.contains('system-settings-overlay')) {
      const trigger = closers.settings.getTrigger()
      if (trigger?.isConnected && trigger.getClientRects().length) return trigger
      return document.querySelector<HTMLElement>('.topbar-more-anchor button, [data-app-focus-root]')
    }
    if (root.classList.contains('background-library-backdrop')) {
      const trigger = closers.background.getLibraryTrigger()
      if (trigger?.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length) return trigger
      return document.querySelector<HTMLElement>(
        '.background-workspace-page .native-action-button.primary:not(:disabled), [data-app-focus-root]',
      )
    }
    if (root.classList.contains('material-library-dialog-overlay')) {
      const trigger = refs.materialLibraryTrigger.current
      if (trigger?.isConnected && !trigger.matches(':disabled') && trigger.getClientRects().length) return trigger
      return document.querySelector<HTMLElement>(
        '.material-library-page .native-action-button:not(:disabled), [data-app-focus-root]',
      )
    }
    if (root.querySelector('.memory-card-manager-dialog')
      && (!previousActive?.isConnected || previousActive === document.body || previousActive === document.documentElement)) {
      // 首次按需加载的占位层会卸载，恢复到结果区的持久入口。
      return document.querySelector<HTMLElement>('[data-result-actions-trigger]')
        ?? document.querySelector<HTMLElement>('[data-app-focus-root]')
    }
    if (!root.classList.contains('document-import-overlay')) return undefined
    return closers.documentImport.resolveRestoreFocusTarget()
  })

  const dispatchTopDialogClose = useStableEvent((root: HTMLElement) => {
    if (root.classList.contains('sync-conflict-overlay')) {
      closers.overlays.closeConflictCenter()
      return
    }
    if (root.querySelector('.command-palette-dialog')) {
      closers.overlays.closeCommandPalette()
      return
    }
    if (root.querySelector('.feedback-center-sheet')) {
      closers.overlays.closeFeedbackCenter()
      return
    }
    if (root.classList.contains('import-tasks-sheet-overlay')) {
      closers.imports.closeTasks()
      return
    }
    if (root.classList.contains('background-library-backdrop')) {
      closers.background.closeLibrary()
      return
    }
    if (root.classList.contains('background-detail-overlay')) {
      closers.background.closeDetail()
      return
    }
    if (root.classList.contains('document-import-overlay')) {
      closers.documentImport.close()
      return
    }
    if (root.classList.contains('import-report-overlay')) {
      closers.imports.closeReport()
      return
    }
    if (root.classList.contains('material-detail-overlay')) {
      closers.material.closeDetail()
      return
    }
    if (root.classList.contains('material-library-dialog-overlay')) {
      closeMaterialLibraryDialog()
      return
    }
    if (root.classList.contains('material-editor-overlay')) {
      closers.material.closeEditor()
      return
    }
    if (root.classList.contains('quote-manager-overlay')) {
      if (root.querySelector('.quote-item-row.editing')) {
        closers.quote.cancelEditing()
        return
      }
      closers.quote.closeManager()
      return
    }
    if (root.classList.contains('memory-study-overlay')) {
      closers.memory.closeStudy()
      return
    }
    if (root.classList.contains('image-viewer-overlay')) {
      imageViewer.setViewer(null)
      return
    }
    if (root.classList.contains('result-fullscreen')) {
      closers.background.closeLibrary()
      closers.result.closeFullscreen()
      return
    }
    if (root.classList.contains('system-settings-overlay')) {
      closers.settings.close()
      return
    }
    if (root.classList.contains('apple-widget-preview-overlay') || root.classList.contains('apple-widget-preview-dialog')) {
      closers.overlays.closeWidgetPreview()
      return
    }
    if (root.classList.contains('custom-fields-overlay')) {
      closers.overlays.closeCustomFields()
      return
    }
    if (!root.classList.contains('confirm-overlay')) return
    if (root.classList.contains('smart-separator-overlay')) {
      closers.separator.closePreview()
      return
    }
    if (root.querySelector('.import-preview-dialog')) {
      closers.imports.closePreview()
      return
    }
    if (root.querySelector('.memory-timeline-dialog')) {
      closers.memory.closeTimeline()
      return
    }
    if (root.querySelector('.memory-card-manager-dialog')) {
      closers.memory.closeCardManager()
      return
    }
    if (confirmation.action) {
      cancelRequestedAction()
      return
    }
    if (confirmation.hasPendingGroupDelete) {
      confirmation.clearPendingGroupDelete()
      return
    }
    if (confirmation.pendingBatchDeleteCount) {
      confirmation.clearPendingBatchDelete()
      return
    }
    if (confirmation.hasPendingGroupItems) confirmation.clearPendingGroupItems()
  })

  /**
   * Escape 关闭的弹层同样要走退场动画。这里只包一层而不是逐个改上面二十多个分支：
   * 退场状态挂在 DOM 而不是某个组件里，收口拿到的正是弹层根节点。
   */
  const closeTopDialog = useStableEvent((root: HTMLElement) => {
    // 语录管理在行内编辑时按 Escape 只退出编辑、弹层不关，不能标记退场，
    // 否则弹层会淡出却仍留在原地。
    const editingInPlace = root.classList.contains('quote-manager-overlay')
      && Boolean(root.querySelector('.quote-item-row.editing'))
    if (editingInPlace) {
      dispatchTopDialogClose(root)
      return
    }
    dismissOverlayElement(root, () => dispatchTopDialogClose(root))
  })

  useDialogA11y({
    active: Boolean(a11y.stateKey),
    activeKey: `${a11y.stateKey}|${dialogA11yRefreshKey}|${dialogContentKey}`,
    onEscape: closeTopDialog,
    resolveRestoreFocusTarget: resolveDialogRestoreFocusTarget,
    rootSelectors: a11y.rootSelectors,
    skipManagedNative: true,
  })

  const requestConfirm = useStableEvent((action: ConfirmAction) => {
    confirmActionResolveRef.current?.(false)
    confirmation.setAction(action)
    return new Promise<boolean>((resolve) => {
      confirmActionResolveRef.current = resolve
    })
  })

  const confirmRequestedAction = useStableEvent(async () => {
    const action = confirmation.action
    if (!action) return
    let confirmed = false
    try {
      confirmed = (await action.onConfirm()) !== false
      if (confirmed && action.danger) performSensoryFeedback('warning')
    } catch (error) {
      runtime.setNotice(errorMessage(error))
    } finally {
      confirmation.setAction(null)
      confirmActionResolveRef.current?.(confirmed)
      confirmActionResolveRef.current = null
    }
  })

  const openImageViewer = useStableEvent((images: PreviewImage[], index: number) => {
    const nextViewer = createImageViewerState(images, index)
    if (nextViewer) imageViewer.setViewer(nextViewer)
  })

  const cancelCurrentSave = useStableEvent(() => {
    save.requestCancellation()
    runtime.setNotice('正在取消保存，当前文件或批次处理完成后会停止')
  })

  return {
    a11y: {
      activeKey: `${a11y.stateKey}|${dialogA11yRefreshKey}|${dialogContentKey}`,
      refreshDialogContentKey,
      resolveDialogRestoreFocusTarget,
    },
    actions: {
      cancelCurrentSave,
      cancelRequestedAction,
      closeMaterialLibraryDialog,
      closeTopDialog,
      confirmRequestedAction,
      openImageViewer,
      requestConfirm,
    },
  }
}