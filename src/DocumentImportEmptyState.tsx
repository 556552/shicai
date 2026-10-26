import { FileText, Upload } from 'lucide-react'
import { NativeButton, NativeEmptyState } from './ui/native'

type DocumentImportEmptyStateProps = {
  loading: boolean
  disabled: boolean
  statusText: string
  onSelectDocument: () => void | Promise<void>
  onRetry?: () => void | Promise<void>
}

/** 读取失败保留来源字段，用原预览区域提供明确恢复入口。 */
export function DocumentImportEmptyState({ loading, disabled, statusText, onSelectDocument, onRetry }: DocumentImportEmptyStateProps) {
  return <NativeEmptyState className="document-preview-empty-state"
    role={loading ? 'status' : onRetry ? 'alert' : undefined}
    icon={loading ? <span className="native-button-spinner" aria-hidden="true" /> : onRetry ? undefined : <FileText size={24} />}
    title={loading ? '正在读取文档…' : onRetry ? '来源读取失败' : '还没有拆分结果'}
    description={loading || onRetry ? statusText : '选择文本、DOCX、EPUB、HTML、PDF、图片或导入网址后，这里会显示可保存的内容。'}
    action={loading ? undefined : <NativeButton variant="primary" disabled={disabled}
      leadingIcon={onRetry ? undefined : <Upload size={17} />} onClick={onRetry ?? onSelectDocument}>
      {onRetry ? '重试' : '选择文档'}
    </NativeButton>}
  />
}