import { lazy, Suspense, type ComponentProps } from 'react'
import { loadFullscreenPresentation, loadResultView, loadSystemSettingsDialog } from './appLazyLoaders'
import { preloadWorkspaceModule } from './workspaceRegistry'

export const DocumentImportDialog = lazy(() =>
  import('../DocumentImportDialog').then((module) => ({ default: module.DocumentImportDialog })),
)
const LazyImagePreviewViewer = lazy(() =>
  import('./resultViewImageViewer').then((module) => ({ default: module.ImagePreviewViewer })),
)
const LazyLoadMoreButton = lazy(async () => ({ default: (await loadResultView()).LoadMoreButton }))
const LazyMediaResultGrid = lazy(async () => ({ default: (await loadResultView()).MediaResultGrid }))
const LazyTextResultPreview = lazy(async () => ({ default: (await loadResultView()).TextResultPreview }))
export const FeedbackCenter = lazy(async () => ({
  default: (await import('./feedbackCenter')).FeedbackCenter,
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

const loadSharedDialogs = () => import('./dialogs')
export const MobileWorkspaceNavigation = lazy(async () => ({ default: (await import('./MobileWorkspaceNavigation')).MobileWorkspaceNavigation }))
export const ConfirmDialog = lazy(async () => ({ default: (await loadSharedDialogs()).ConfirmDialog }))
export const ImportPreviewDialog = lazy(async () => ({ default: (await loadSharedDialogs()).ImportPreviewDialog }))
export const SmartSeparatorPreviewDialog = lazy(async () => ({ default: (await loadSharedDialogs()).SmartSeparatorPreviewDialog }))
export const AppleWidgetPreviewDialog = lazy(async () => ({ default: (await import('./appleWidgetPreviewDialog')).AppleWidgetPreviewDialog }))
export const CommandPaletteDialog = lazy(async () => ({ default: (await import('./commandPaletteDialog')).CommandPaletteDialog }))
export const ImportReportDialog = lazy(async () => ({ default: (await import('./importReportDialog')).ImportReportDialog }))
export const MaterialDetailDialog = lazy(async () => ({ default: (await import('./materialDetailDialog')).MaterialDetailDialog }))
export const CustomFieldManagerDialog = lazy(async () => ({ default: (await import('./customFieldsDialog')).CustomFieldManagerDialog }))
export const QuoteManagerDialog = lazy(async () => ({ default: (await import('./quoteManagerDialog')).QuoteManagerDialog }))
// 中文注释：导入任务 Sheet 与其它对话框一致按需加载，避免把弹层代码焊进首屏入口。
export const ImportTasksSheet = lazy(async () => ({ default: (await import('./importTasksSheet')).ImportTasksSheet }))
const loadMemoryDialogs = () => import('./memoryDialogs')
export const MemoryCardManagerDialog = lazy(async () => ({ default: (await loadMemoryDialogs()).MemoryCardManagerDialog }))
export const MemoryStudyDialog = lazy(async () => ({ default: (await loadMemoryDialogs()).MemoryStudyDialog }))
export const MemoryTimelineDialog = lazy(async () => ({ default: (await loadMemoryDialogs()).MemoryTimelineDialog }))
export const SyncConflictCenter = lazy(async () => ({ default: (await import('./syncConflictCenter')).SyncConflictCenter }))

export const ResultFullscreenDialog = lazy(async () => ({ default: (await loadFullscreenPresentation()).ResultFullscreenDialog }))
export const HistoryPanel = lazy(async () => {
  const module = await preloadWorkspaceModule('history') as typeof import('./historyPanel')
  return { default: module.HistoryPanel }
})

const loadGeneratorWorkspace = () => preloadWorkspaceModule('generator') as Promise<typeof import('./generatorInspector')>
export const GeneratorInspector = lazy(async () => {
  const module = await loadGeneratorWorkspace()
  return { default: module.GeneratorInspector }
})
export const GeneratorWorkspaceOverview = lazy(async () => {
  const module = await loadGeneratorWorkspace()
  return { default: module.GeneratorWorkspaceOverview }
})
export const GeneratorSourcePicker = lazy(async () => {
  const module = await loadGeneratorWorkspace()
  return { default: module.GeneratorSourcePicker }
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
export const SystemSettingsDialog = lazy(async () => {
  const module = await loadSystemSettingsDialog()
  return { default: module.SystemSettingsDialog }
})
