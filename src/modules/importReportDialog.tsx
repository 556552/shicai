import { RefreshCw } from 'lucide-react'
import type { ImportItemStatus, ImportReportFilter, ImportTaskItem, ImportTaskSession } from './appSupport'
import {
  formatFileSize,
  importItemOcrLabel,
  importItemPageNumber,
  importItemStatusLabel,
  importPriorityLabel,
  importTaskStatusLabel,
} from './appSupport'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState, NativeMenu, NativeSearchField } from '../ui/native'
import { IMPORT_REPORT_OVERSCAN, IMPORT_REPORT_ROW_HEIGHT, IMPORT_REPORT_VIRTUAL_THRESHOLD } from './appRuntimeConstants'
import '../styles/apple-import-tasks.css'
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
  return (
    <DialogPortal>
    <NativeDialog className="import-report-dialog" overlayClassName="import-report-overlay"
      label="导入报告" title="导入报告" onClose={onClose} aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
      footer={<NativeButton className="native-action-button" onClick={onClose}>关闭</NativeButton>}
    >
        <div className="import-report-identity">
          <strong>{session.sourceFileName || `导入任务 ${session.id}`}</strong>
          <small>{importTaskStatusLabel(session.status)} · 成功 {session.savedCount} · 跳过 {session.skippedCount} · 失败 {session.failedCount}</small>
        </div>
        <div className="button-row import-report-actions">
          {session.failedCount && retryAvailable ? (
            <NativeButton className="native-action-button" onClick={() => onRetryFailed(session)} disabled={busy}>重试失败</NativeButton>
          ) : null}
          <NativeButton className="native-action-button" onClick={() => onExportJson(session)}>JSON</NativeButton>
          <NativeButton className="native-action-button" onClick={() => onExportCsv(session, items)}>CSV</NativeButton>
        </div>
        {/* 汇总表保留真实任务值，时间与锁信息仍可从表格说明中查看。 */}
        <table className="import-report-summary" aria-label="导入汇总"
          title={[
            ocrQualityText,
            session.startedAt ? `开始 ${session.startedAt}` : '',
            session.completedAt ? `完成 ${session.completedAt}` : '',
            session.nextRetryAt ? `下次重试 ${session.nextRetryAt}` : '',
          ].filter(Boolean).join(' · ')}
        >
          <thead><tr>{['总数', '已暂存', '优先级', '重试', '预计', '素材库'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody><tr>
            <td>{session.totalCount}</td><td>{session.uploadedCount}</td>
            <td>{importPriorityLabel(session.priority)}</td><td>{session.retryCount}</td>
            <td>{formatFileSize(session.estimatedBytes)}</td><td>{session.targetGroupName ?? session.targetGroupId ?? '未指定'}</td>
          </tr></tbody>
        </table>
        {session.errorMessage ? <div className="notice compact" role="alert">{session.errorMessage}</div> : null}
        <div className="import-report-tools">
          <label>
          <span>搜索来源、页码、错误或标题</span>
          <NativeSearchField
            aria-label="搜索来源、页码、错误或标题"
            fieldClassName="search-box"
            value={search}
            onChange={
              (event) => onSearchChange(event.target.value)}
            placeholder=""
          />
          </label>
          <label><span>状态筛选</span>
          <NativeMenu
            aria-label="状态筛选"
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
          </label>
          <small className="visually-hidden" role="status">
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
            <article className={`import-report-item ${item.status}`} key={item.id}
              title={[item.textPreview, item.targetGroupId ? `库 ${item.targetGroupId}` : '', item.materialItemId ? `素材 ${item.materialItemId}` : '', item.sourceMeta?.sourceLabel].filter(Boolean).join(' · ')}>

              <div>
                <strong>{item.title || item.clientItemId}</strong>
                <small>
                  {importItemStatusLabel(item.status)} · {item.itemType === 'text' ? '文本' : item.itemType === 'image' ? '图片' : item.itemType}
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
              ) : <span className="import-report-item-status">{importItemStatusLabel(item.status)}</span>}
              {item.errorMessage ? <p role="alert">{item.errorMessage}</p> : null}
            </article>
          )}
          emptyState={(
            <NativeEmptyState
              className="native-empty-state"
              icon={<span className="import-empty-file-icon" aria-hidden="true" />}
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
    </NativeDialog>
    </DialogPortal>
  )
}
