import { Suspense, type ComponentProps } from 'react'
import {
  ConfirmDialog,
  DocumentImportDialog,
  ImagePreviewViewer,
  ImportPreviewDialog,
} from './appLazyComponents'
import { DeferredDialogLoading } from './deferredDialogLoading'

export type AppImportConfirmations = {
  batchDelete: ComponentProps<typeof ConfirmDialog> | null
  clearGroup: ComponentProps<typeof ConfirmDialog> | null
  deleteGroup: ComponentProps<typeof ConfirmDialog> | null
  requestedAction: ComponentProps<typeof ConfirmDialog> | null
}

export type AppImportDialogsProps = {
  confirmations: AppImportConfirmations
  documentImport: ComponentProps<typeof DocumentImportDialog> | null
  imageViewer: ComponentProps<typeof ImagePreviewViewer> | null
  importPreview: ComponentProps<typeof ImportPreviewDialog> | null
  onDeferredReady: () => void
}

/** Import, destructive confirmation, and imported-image preview dialogs. */
export function AppImportDialogs({
  confirmations,
  documentImport,
  imageViewer,
  importPreview,
  onDeferredReady,
}: AppImportDialogsProps) {
  return (
    <>
      {documentImport ? (
        <Suspense fallback={<DeferredDialogLoading label="文档导入" onReady={onDeferredReady} />}>
          <DocumentImportDialog {...documentImport} />
        </Suspense>
      ) : null}

      {importPreview ? <ImportPreviewDialog {...importPreview} /> : null}
      {confirmations.deleteGroup ? <ConfirmDialog {...confirmations.deleteGroup} /> : null}
      {confirmations.batchDelete ? <ConfirmDialog {...confirmations.batchDelete} /> : null}
      {confirmations.clearGroup ? <ConfirmDialog {...confirmations.clearGroup} /> : null}
      {confirmations.requestedAction ? <ConfirmDialog {...confirmations.requestedAction} /> : null}
      {imageViewer ? <ImagePreviewViewer {...imageViewer} /> : null}
    </>
  )
}
