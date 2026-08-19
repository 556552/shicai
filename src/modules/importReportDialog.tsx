import { Download, RefreshCw, Search, X } from 'lucide-react'
import type { ImportItemStatus, ImportReportFilter, ImportTaskItem, ImportTaskSession } from './appSupport'
import {
  formatFileSize,
  importItemOcrLabel,
  importItemPageNumber,
  importItemStatusLabel,
  importPriorityLabel,
  importTaskStatusLabel,
} from './appSupport'
import { DialogPortal, NativeButton, NativeEmptyState, NativeMenu, NativeSearchField, useDismissTransition } from '../ui/native'
import { IMPORT_REPORT_OVERSCAN, IMPORT_REPORT_ROW_HEIGHT, IMPORT_REPORT_VIRTUAL_THRESHOLD } from './appRuntimeConstants'
import { VirtualFixedList } from './VirtualFixedList'

export type ImportReportDialogProps = {
  busy: boolean
  session: ImportTaskSession
  filter: ImportReportFilter
  search: string
  items: ImportTaskItem[]
  counts: Record<ImportItemStatus | 'pending', number>
  ocrQualityText: string
  onSearchChange: (value: string) => void
  onFilterChange: (filter: ImportReportFilter) => void
  onClose: () => void
  onRetryFailed: (session: ImportTaskSession) => void | Promise<void>
  onRetryItem: (session: ImportTaskSession, item: ImportTaskItem) => void | Promise<void>
  onExportJson: (session: ImportTaskSession) => void | Promise<void>
  onExportCsv: (session: ImportTaskSession, items: ImportTaskItem[]) => void | Promise<void>
}

export function ImportReportDialog({
  busy,
  session,
  filter,
  search,
  items,
  counts,
  ocrQualityText,
  onSearchChange,
  onFilterChange,
  onClose,
  onRetryFailed,
  onRetryItem,
  onExportJson,
  onExportCsv,
}: ImportReportDialogProps) {
  const retryAvailable = ['failed', 'paused', 'cancelled'].includes(session.status)
  const { closing, requestClose } = useDismissTransition(onClose)
  return (
    <DialogPortal>
    <section
      className={`import-report-overlay${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="导入报告"
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
    >
      <div className={`import-report-dialog${closing ? ' closing' : ''}`}>
        <header className="import-report-header">
          <div>
            <span className="eyebrow">导入报告</span>
            <strong>{session.sourceFileName || `导入任务 ${session.id}`}</strong>
            <small>
              {importTaskStatusLabel(session.status)} · 成功 {session.savedCount} · 跳过 {session.skippedCount} · 失败 {session.failedCount}
            </small>
          </div>
          <div className="button-row">
            {session.failedCount && retryAvailable ? (
              <NativeButton className="native-action-button" onClick={
                () => onRetryFailed(session)} disabled={busy}>
                <RefreshCw size={17} />
                <span>重试失败</span>
              </NativeButton>
            ) : null}
            <NativeButton className="native-action-button" onClick={
              () => onExportJson(session)}>
              <Download size={17} />
              <span>JSON</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={
              () => onExportCsv(session, items)}>
              <Download size={17} />
              <span>CSV</span>
            </NativeButton>
            <NativeButton className="native-icon-action" title="关闭" onClick={requestClose}>
              <X size={20} />
            </NativeButton>
          </div>
        </header>
        <div className="import-report-stats">
          <span>总数 {session.totalCount}</span>
          <span>已暂存 {session.uploadedCount}</span>
          <span>优先级 {importPriorityLabel(session.priority)}</span>
          <span>重试 {session.retryCount}</span>
          <span>预计 {formatFileSize(session.estimatedBytes)}</span>
          <span>素材库 {session.targetGroupName ?? session.targetGroupId ?? '未指定'}</span>
          {ocrQualityText ? <span>{ocrQualityText}</span> : null}
          {session.startedAt ? <span>开始 {session.startedAt}</span> : null}
          {session.completedAt ? <span>完成 {session.completedAt}</span> : null}
          {session.nextRetryAt ? <span>下次重试 {session.nextRetryAt}</span> : null}
        </div>
        {session.errorMessage ? <div className="notice compact" role="alert">{session.errorMessage}</div> : null}
        <div className="import-report-tools">
          <NativeSearchField
            fieldClassName="search-box"
            value={search}
            onChange={
              (event) => onSearchChange(event.target.value)}
            placeholder="搜索来源、页码、错误或标题"
          />
          <NativeMenu
            className="filter-select"
            value={filter}
            onChange={
              (event) => onFilterChange(event.target.value as ImportReportFilter)}
          >
            <option value="all">全部 {session.items.length}</option>
            <option value="failed">失败 {counts.failed}</option>
            <option value="pending">待处理 {counts.pending}</option>
            <option value="saved">已保存 {counts.saved}</option>
            <option value="skipped">已跳过 {counts.skipped}</option>
            <option value="rolled_back">已撤回 {counts.rolled_back}</option>
          </NativeMenu>
          <small>
            {items.length} 条明细
            {session.lockedBy ? ` · ${session.lockedBy}` : ''}
            {session.lockedAt ? ` · 锁定 ${session.lockedAt}` : ''}
            {session.heartbeatAt ? ` · 心跳 ${session.heartbeatAt}` : ''}
          </small>
        </div>
        {/* 中文注释：R3——滚动窗口 state 收敛进 VirtualFixedList，明细滚动只重渲染列表容器组件 */}
        <VirtualFixedList
          items={items}
          threshold={IMPORT_REPORT_VIRTUAL_THRESHOLD}
          rowHeight={IMPORT_REPORT_ROW_HEIGHT}
          overscan={IMPORT_REPORT_OVERSCAN}
          className="import-report-list"
          spacerClassName="import-report-spacer"
          renderRow={
            (item) => (
            <article className={`import-report-item ${item.status}`} key={item.id}>
              <div>
                <strong>{item.title || item.clientItemId}</strong>
                <small>
                  {importItemStatusLabel(item.status)} · {item.itemType}
                  {item.targetGroupId ? ` · 库 ${item.targetGroupId}` : ''}
                  {item.materialItemId ? ` · 素材 ${item.materialItemId}` : ''}
                  {typeof item.sourceMeta?.sourceLabel === 'string' ? ` · ${item.sourceMeta.sourceLabel}` : ''}
                  {importItemPageNumber(item.sourceMeta) ? ` · 第 ${importItemPageNumber(item.sourceMeta)} 页` : ''}
                  {importItemOcrLabel(item.sourceMeta) ? ` · ${importItemOcrLabel(item.sourceMeta)}` : ''}
                  {item.retryCount ? ` · 重试 ${item.retryCount}` : ''}
                </small>
              </div>
              {item.status === 'failed' && retryAvailable ? (
                <NativeButton className="native-action-button" onClick={
                  () => onRetryItem(session, item)} disabled={busy}>
                  <RefreshCw size={15} />
                  <span>重试此项</span>
                </NativeButton>
              ) : null}
              {item.errorMessage ? <p role="alert">{item.errorMessage}</p> : item.textPreview ? <p>{item.textPreview}</p> : null}
            </article>
          )}
          emptyState={(
            <NativeEmptyState
              className="native-empty-state"
              icon={<Search size={22} />}
              title="没有匹配的导入明细"
              description="可以清空搜索或切换为全部状态查看完整报告。"
              action={(
                <NativeButton
                  className="native-action-button"
                  type="button"
                  onClick={
                    () => {
                    onSearchChange('')
                    onFilterChange('all')
                  }}
                >
                  <RefreshCw size={16} />
                  <span>重置筛选</span>
                </NativeButton>
              )}
            />
          )}
        />
      </div>
    </section>
    </DialogPortal>
  )
}
