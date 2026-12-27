import { createElement, lazy as reactLazy, Suspense, useState, type ComponentProps, type ComponentType, type LazyExoticComponent } from 'react'
import { loadFullscreenPresentation, loadResultView, loadSystemSettingsDialog } from './appLazyLoaders'
import { preloadWorkspaceModule } from './workspaceRegistry'
import { loadDeferredModule } from '../ui/deferredModule'
import { NativeButton } from '../ui/NativeButton'
import { DeferredDialogLoading } from './deferredDialogLoading'

// React.lazy 会记住拒绝的 Promise。失败时只替换当前入口，显式重试使用独立的备用分包。
function lazy<Props extends object>(load: (retry: boolean) => Promise<{ default: ComponentType<Props> }>) {
  // 关闭再打开时沿用已请求过的备用入口，避免再次显示首次失败。
  let useBackup = false
  function attempt(retry: boolean): LazyExoticComponent<ComponentType<Props>> {
    return reactLazy<ComponentType<Props>>(() => loadDeferredModule(() => load(retry)).catch(() => ({
      default: function LoadFailure(props: Props) {
        const [retrying, setRetrying] = useState(!retry && useBackup)
        if (retrying) return createElement(Backup, props)
        const { onClose, onCancel } = props as { onClose?: () => void; onCancel?: () => void }
        const close = onClose ?? onCancel
        const message = <>
          <p>{retry ? '重试仍未成功，请先保存草稿再刷新页面。' : '加载失败，请检查网络后重试。'}</p>
          {!retry && <NativeButton onClick={() => { useBackup = true; setRetrying(true) }}>重试</NativeButton>}
          {close && <NativeButton onClick={close}>取消</NativeButton>}
        </>
        return close
          ? <DeferredDialogLoading label="工具" onClose={close} loading={false}>{message}</DeferredDialogLoading>
          : <div role="alert" className="notice compact">{message}</div>
      },
    })))
  }
  const Backup = attempt(true)
  return attempt(false)
}

export const DocumentImportDialog = lazy(async (retry) => ({
  default: (await (retry ? import('../DocumentImportDialog?retry') : import('../DocumentImportDialog'))).DocumentImportDialog,
}))
const LazyImagePreviewViewer = lazy(async (retry) => ({
  default: (await (retry ? import('./resultViewImageViewer?retry') : import('./resultViewImageViewer'))).ImagePreviewViewer,
}))
const LazyLoadMoreButton = lazy(async (retry) => ({ default: (await loadResultView(retry)).LoadMoreButton }))
const LazyMediaResultGrid = lazy(async (retry) => ({ default: (await loadResultView(retry)).MediaResultGrid }))
const LazyTextResultPreview = lazy(async (retry) => ({ default: (await loadResultView(retry)).TextResultPreview }))
export const FeedbackCenter = lazy(async (retry) => ({
  default: (await (retry ? import('./feedbackCenter?retry') : import('./feedbackCenter'))).FeedbackCenter,
}))

export function ImagePreviewViewer(props: ComponentProps<(typeof import('./resultViewImageViewer'))['ImagePreviewViewer']>) {
  return <Suspense fallback={null}><LazyImagePreviewViewer {...props} /></Suspense>
}

export function LoadMoreButton(props: ComponentProps<(typeof import('../resultView'))['LoadMoreButton']>) {
  return <Suspense fallback={null}><LazyLoadMoreButton {...props} /></Suspense>
}

export function MediaResultGrid(props: ComponentProps<(typeof import('../resultView'))['MediaResultGrid']>) {
  return <Suspense fallback={null}><LazyMediaResultGrid {...props} /></Suspense>
}

export function TextResultPreview(props: ComponentProps<(typeof import('../resultView'))['TextResultPreview']>) {
  return (
    <Suspense fallback={<div className="text-result-preview result-preview-loading" role="status">正在排版结果…</div>}>
      <LazyTextResultPreview {...props} />
    </Suspense>
  )
}

const loadSharedDialogs = (retry: boolean) => (retry ? import('./dialogs?retry') : import('./dialogs'))
export const MobileWorkspaceNavigation = lazy(async (retry) => ({ default: (await (retry ? import('./MobileWorkspaceNavigation?retry') : import('./MobileWorkspaceNavigation'))).MobileWorkspaceNavigation }))
export const ConfirmDialog = lazy(async (retry) => ({ default: (await loadSharedDialogs(retry)).ConfirmDialog }))
export const ImportPreviewDialog = lazy(async (retry) => ({ default: (await loadSharedDialogs(retry)).ImportPreviewDialog }))
export const SmartSeparatorPreviewDialog = lazy(async (retry) => ({ default: (await loadSharedDialogs(retry)).SmartSeparatorPreviewDialog }))
export const AppleWidgetPreviewDialog = lazy(async (retry) => ({ default: (await (retry ? import('./appleWidgetPreviewDialog?retry') : import('./appleWidgetPreviewDialog'))).AppleWidgetPreviewDialog }))
export const CommandPaletteDialog = lazy(async (retry) => ({ default: (await (retry ? import('./commandPaletteDialog?retry') : import('./commandPaletteDialog'))).CommandPaletteDialog }))
export const ImportReportDialog = lazy(async (retry) => ({ default: (await (retry ? import('./importReportDialog?retry') : import('./importReportDialog'))).ImportReportDialog }))
export const MaterialDetailDialog = lazy(async (retry) => ({ default: (await (retry ? import('./materialDetailDialog?retry') : import('./materialDetailDialog'))).MaterialDetailDialog }))
export const CustomFieldManagerDialog = lazy(async (retry) => ({ default: (await (retry ? import('./customFieldsDialog?retry') : import('./customFieldsDialog'))).CustomFieldManagerDialog }))
export const QuoteManagerDialog = lazy(async (retry) => ({ default: (await (retry ? import('./quoteManagerDialog?retry') : import('./quoteManagerDialog'))).QuoteManagerDialog }))
// 中文注释：导入任务 Sheet 与其它对话框一致按需加载，避免把弹层代码焊进首屏入口。
export const ImportTasksSheet = lazy(async (retry) => ({ default: (await (retry ? import('./importTasksSheet?retry') : import('./importTasksSheet'))).ImportTasksSheet }))
const loadMemoryDialogs = (retry: boolean) => (retry ? import('./memoryDialogs?retry') : import('./memoryDialogs'))
export const MemoryCardManagerDialog = lazy(async (retry) => ({ default: (await loadMemoryDialogs(retry)).MemoryCardManagerDialog }))
export const MemoryStudyDialog = lazy(async (retry) => ({ default: (await loadMemoryDialogs(retry)).MemoryStudyDialog }))
export const MemoryTimelineDialog = lazy(async (retry) => ({ default: (await loadMemoryDialogs(retry)).MemoryTimelineDialog }))
export const SyncConflictCenter = lazy(async (retry) => ({ default: (await (retry ? import('./syncConflictCenter?retry') : import('./syncConflictCenter'))).SyncConflictCenter }))

export const ResultFullscreenDialog = lazy(async (retry) => ({ default: (await loadFullscreenPresentation(retry)).ResultFullscreenDialog }))
export const HistoryPanel = lazy(async () => {
  const module = await preloadWorkspaceModule('history') as typeof import('./historyPanel')
  return { default: module.HistoryPanel }
})

export const MaterialLibraryWorkspace = lazy(async () => {
  const module = await preloadWorkspaceModule('materials') as typeof import('./materialLibraryWorkspace')
  return { default: module.MaterialLibraryWorkspace }
})
export const MemoryWorkspace = lazy(async () => {
  const module = await preloadWorkspaceModule('memory') as typeof import('./memoryWorkspace')
  return { default: module.MemoryWorkspace }
})
export const ExamWorkspace = lazy(async () => ({ default: ((await preloadWorkspaceModule('exam')) as typeof import('./examWorkspace')).ExamWorkspace }))
export const SystemSettingsDialog = lazy(async (retry) => {
  const module = await loadSystemSettingsDialog(retry)
  return { default: module.SystemSettingsDialog }
})
