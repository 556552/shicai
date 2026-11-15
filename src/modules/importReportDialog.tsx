import { RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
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
  // 明细独立于固定行高列表，长标题和错误在触屏上也能完整阅读。
  const [detailItem, setDetailItem] = useState<ImportTaskItem | null>(null)
  const [rowHeight, setRowHeight] = useState(IMPORT_REPORT_ROW_HEIGHT)
  // 摘要随字号增高；按实际行高计算占位，避免固定步长让相邻明细互相覆盖。
  const measureRow = useCallback((row: HTMLElement | null) => {
    if (!row) return
    const measure = () => {
      if (!row.parentElement?.classList.contains('virtualized')) return
      const style = getComputedStyle(row)
      const height = parseFloat(style.height) + parseFloat(style.marginBottom)
      setRowHeight(current => current === height ? current : height)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  }, [])
  const retryAvailable = ['failed', 'paused', 'cancelled'].includes(session.status)
  const partial = Boolean(session.itemsPartial || session.items.length < session.totalCount)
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
          <NativeButton className="native-action-button" disabled={partial} onClick={() => onExportJson(session)}>JSON</NativeButton>
          <NativeButton className="native-action-button" disabled={partial} onClick={() => onExportCsv(session, items)}>CSV</NativeButton>
        </div>
        {partial ? <p className="notice compact" role="status">当前显示 {session.items.length}/{session.totalCount} 条预览。完整明细加载后可导出报告；未加载成功时请刷新任务。</p> : null}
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
        {/* 中文注释：R3——滚动窗口 state 收敛进 VirtualFixedList，明细滚动只重渲染列表容器组件；虚拟列表保留两行可视量，少量明细与空态按内容保底，避免短视口压成零高度 */}
        <VirtualFixedList
          items={items}
          threshold={IMPORT_REPORT_VIRTUAL_THRESHOLD}
          rowHeight={rowHeight}
          overscan={IMPORT_REPORT_OVERSCAN}
          className="import-report-list"
          containerProps={{ style: { minHeight: items.length > IMPORT_REPORT_VIRTUAL_THRESHOLD ? rowHeight * 2 : 'max-content' } }}
          spacerClassName="import-report-spacer"
          renderRow={
            (item) => (
            <article className={`import-report-item ${item.status}`} key={item.id} ref={measureRow}
              title={[item.textPreview, item.targetGroupId ? `库 ${item.targetGroupId}` : '', item.materialItemId ? `素材 ${item.materialItemId}` : '', item.sourceMeta?.sourceLabel].filter(Boolean).join(' · ')}>

              <div>
                <strong>{item.title || item.clientItemId}</strong>
                <small>
                  {importItemStatusLabel(item.status)} · {item.itemType === 'text' ? '文本' : item.itemType === 'image' ? '图片' : item.itemType}
                  {importItemPageNumber(item.sourceMeta) ? ` · 第 ${importItemPageNumber(item.sourceMeta)} 页` : ''}
                  {importItemOcrLabel(item.sourceMeta) ? ` · ${importItemOcrLabel(item.sourceMeta)}` : ''}
                  {item.retryCount ? ` · 重试 ${item.retryCount}` : ''}
                </small>
                {item.errorMessage ? <small role="alert">{item.errorMessage}</small> : null}
              </div>
              <div className="button-row import-report-item-actions">
              <NativeButton className="native-action-button" onClick={() => setDetailItem(item)} aria-label={`查看导入明细：${item.title || item.clientItemId}`}>详情</NativeButton>
              {item.status === 'failed' && retryAvailable ? (
                <NativeButton className="native-action-button primary" onClick={
                  () => onRetryItem(session, item)} disabled={busy}>
                  <RefreshCw size={15} />
                  <span>重试此项</span>
                </NativeButton>
              ) : <span className="import-report-item-status">{importItemStatusLabel(item.status)}</span>}
              </div>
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
    {detailItem ? <NativeDialog className="import-report-detail-dialog" overlayClassName="import-report-overlay" label="导入明细" title="导入明细" onClose={() => setDetailItem(null)} footer={<NativeButton onClick={() => setDetailItem(null)}>完成</NativeButton>}>
      <dl className="confirmation-details">
        <div><dt>标题</dt><dd>{detailItem.title || detailItem.clientItemId}</dd></div>
        <div><dt>状态</dt><dd>{importItemStatusLabel(detailItem.status)}</dd></div>
        {typeof detailItem.sourceMeta?.sourceLabel === 'string' && detailItem.sourceMeta.sourceLabel ? <div><dt>来源</dt><dd>{detailItem.sourceMeta.sourceLabel}</dd></div> : null}
        {detailItem.textPreview ? <div><dt>内容预览</dt><dd>{detailItem.textPreview}</dd></div> : null}
        {detailItem.errorMessage ? <div><dt>错误信息</dt><dd role="alert">{detailItem.errorMessage}</dd></div> : null}
      </dl>
    </NativeDialog> : null}
    </DialogPortal>
  )
}
