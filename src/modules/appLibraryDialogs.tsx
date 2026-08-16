import type { ComponentProps } from 'react'
import {
  CustomFieldManagerDialog,
  ImportReportDialog,
  ImportTasksSheet,
  MaterialDetailDialog,
  QuoteManagerDialog,
  SmartSeparatorPreviewDialog,
} from './appLazyComponents'
import { ComplexMaterialEditorDialog } from './complexMaterialEditorDialog'

export type AppLibraryDialogsProps = {
  complexEditor: ComponentProps<typeof ComplexMaterialEditorDialog>
  customFields: ComponentProps<typeof CustomFieldManagerDialog> | null
  importReport: ComponentProps<typeof ImportReportDialog> | null
  importTasks: ComponentProps<typeof ImportTasksSheet> | null
  materialDetail: ComponentProps<typeof MaterialDetailDialog> | null
  quoteManager: ComponentProps<typeof QuoteManagerDialog> | null
  separatorPreview: ComponentProps<typeof SmartSeparatorPreviewDialog> | null
}

/** Material-library authoring dialogs, including related import and quote workflows. */
export function AppLibraryDialogs({
  complexEditor,
  customFields,
  importReport,
  importTasks,
  materialDetail,
  quoteManager,
  separatorPreview,
}: AppLibraryDialogsProps) {
  return (
    <>
      {separatorPreview ? <SmartSeparatorPreviewDialog {...separatorPreview} /> : null}
      {importReport ? <ImportReportDialog {...importReport} /> : null}
      {customFields ? <CustomFieldManagerDialog {...customFields} /> : null}
      {materialDetail ? <MaterialDetailDialog {...materialDetail} /> : null}
      <ComplexMaterialEditorDialog {...complexEditor} />
      {importTasks ? <ImportTasksSheet {...importTasks} /> : null}
      {quoteManager ? <QuoteManagerDialog {...quoteManager} /> : null}
    </>
  )
}
