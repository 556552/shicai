import { NativeButton, NativeEmptyState } from './ui/native'

type DocumentImportEmptyStateProps = {
  loading: boolean
  disabled: boolean
  statusText: string
  onSelectDocument: () => void | Promise<void>
  onCancelRead: () => void
  onRetry?: () => void | Promise<void>
}

/** 读取失败保留来源字段，用原预览区域提供明确恢复入口。 */
export function DocumentImportEmptyState({ loading, disabled, statusText, onSelectDocument, onCancelRead, onRetry }: DocumentImportEmptyStateProps) {
  return <NativeEmptyState className={`document-preview-empty-state${loading ? ' reading' : ''}`}
    role={loading ? 'status' : onRetry ? 'alert' : undefined}
    icon={onRetry ? undefined : <span className="document-import-empty-file-icon" aria-hidden="true" />}
    title={loading ? '正在读取文档…' : onRetry ? '来源读取失败' : '还没有拆分结果'}
    description={loading ? '正在解析文件内容。完成后将显示拆分预览，你可以随时取消读取。' : onRetry ? <span title={statusText}>请检查来源地址或网络连接，然后重试。</span> : '选择文本、DOCX、EPUB、HTML、PDF、图片或导入网址后，这里会显示可保存的内容。'}
    action={loading ? <>
      <NativeButton variant="primary" onClick={onCancelRead}>取消读取</NativeButton>
      <span className="document-read-progress" role="progressbar" aria-label="文档读取进度"><span /></span>
    </> : <NativeButton variant="primary" disabled={disabled} onClick={onRetry ?? onSelectDocument}>
      {onRetry ? '重试' : '选择文档'}
    </NativeButton>}
  />
}