import { Pencil, RefreshCw, Settings, X } from 'lucide-react'
import type { ComponentProps, KeyboardEventHandler, RefObject } from 'react'
import type { MaterialDetailViewer } from './appSupport'
import { materialTags, materialTypeLabel, materialValuePreview, normalizedWeight } from './appSupport'
import { MediaResultGrid } from '../resultView'
import type { MediaHistoryPayload } from '../resultTypes'
import { NativeButton } from '../ui/native'

type MediaResultGridProps = ComponentProps<typeof MediaResultGrid>

export type MaterialDetailDialogProps = {
  viewer: MaterialDetailViewer
  payload: MediaHistoryPayload | null
  dialogRef: RefObject<HTMLDivElement | null>
  displayDiagnosticsVisible: boolean
  showDiagnostics: boolean
  displayConfig: MediaResultGridProps['displayConfig']
  displayConfigs: MediaResultGridProps['displayConfigs']
  expandedKeys: MediaResultGridProps['expandedKeys']
  onDialogKeyDown: KeyboardEventHandler<HTMLElement>
  onClose: () => void
  onEdit: () => void
  onRetry: () => void | Promise<void>
  onToggleDiagnostics: () => void
  onCopyDisplay: MediaResultGridProps['onCopyDisplay']
  onToggleExpanded: MediaResultGridProps['onToggleExpanded']
  onOpenImage: MediaResultGridProps['onOpenImage']
}

export function MaterialDetailDialog({
  viewer,
  payload,
  dialogRef,
  displayDiagnosticsVisible,
  showDiagnostics,
  displayConfig,
  displayConfigs,
  expandedKeys,
  onDialogKeyDown,
  onClose,
  onEdit,
  onRetry,
  onToggleDiagnostics,
  onCopyDisplay,
  onToggleExpanded,
  onOpenImage,
}: MaterialDetailDialogProps) {
  const tags = materialTags(viewer.item)

  return (
    <section
      className="material-detail-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="素材详情"
      aria-busy={viewer.loading}
      data-dialog-busy={viewer.loading ? 'true' : undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="material-detail-dialog"
        ref={dialogRef}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
      >
        <header className="material-detail-header">
          <div>
            <span className="eyebrow">{materialTypeLabel(viewer.item)}</span>
            <strong>
              {viewer.item.title?.trim() || materialValuePreview(viewer.item.value)}
            </strong>
            <small>
              权重 {normalizedWeight(viewer.item.weight)}
              {tags.length ? ` · ${tags.map((tag) => `#${tag}`).join(' ')}` : ''}
            </small>
          </div>
          <div className="button-row">
            <NativeButton className="native-action-button" type="button" onClick={onEdit}>
              <Pencil size={17} />
              <span>编辑</span>
            </NativeButton>
            <NativeButton
              className={displayDiagnosticsVisible ? 'native-action-button active' : 'native-action-button'}
              type="button"
              onClick={onToggleDiagnostics}
            >
              <Settings size={17} />
              <span>诊断</span>
            </NativeButton>
            <NativeButton className="native-icon-action" title="关闭" onClick={onClose}>
              <X size={20} />
            </NativeButton>
          </div>
        </header>

        <div className="material-detail-body">
          {viewer.errorMessage ? (
            <div className="material-detail-error" role="alert">
              <div>
                <strong>素材详情读取失败</strong>
                <span>{viewer.errorMessage}</span>
              </div>
              <NativeButton className="native-action-button" type="button" onClick={onRetry}>
                <RefreshCw size={16} />
                <span>重试</span>
              </NativeButton>
            </div>
          ) : null}
          {viewer.loading ? (
            <div className="native-empty-state" role="status" aria-live="polite">正在读取素材详情...</div>
          ) : payload ? (
            <MediaResultGrid
              payload={payload}
              assets={viewer.assets}
              visibleLimit={1}
              density="standard"
              displayMode="auto"
              displayConfig={displayConfig}
              displayConfigs={displayConfigs}
              expandedKeys={expandedKeys}
              showDiagnostics={showDiagnostics}
              onCopyDisplay={onCopyDisplay}
              onToggleExpanded={onToggleExpanded}
              fullscreen
              onOpenImage={onOpenImage}
            />
          ) : null}
        </div>
      </div>
    </section>
  )
}
