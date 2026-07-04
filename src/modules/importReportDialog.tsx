import { Download, RefreshCw, Search, X } from 'lucide-react'
import type { RefObject } from 'react'
import type { ImportItemStatus, ImportReportFilter, ImportTaskItem, ImportTaskSession } from './appSupport'
import {
  formatFileSize,
  importItemOcrLabel,
  importItemPageNumber,
  importItemStatusLabel,
  importPriorityLabel,
  importTaskStatusLabel,
} from './appSupport'
import { NativeButton, NativeEmptyState, NativeMenu, NativeTextField } from '../ui/native'

export type ImportReportDialogProps = {
  busy: boolean
  session: ImportTaskSession
  filter: ImportReportFilter
  search: string
  items: ImportTaskItem[]
  visibleItems: ImportTaskItem[]
  counts: Record<ImportItemStatus | 'pending', number>
  ocrQualityText: string
  virtualEnabled: boolean
  virtualBefore: number
  virtualAfter: number
  virtualContainerRef: RefObject<HTMLDivElement | null>
  onSearchChange: (value: string) => void
  onFilterChange: (filter: ImportReportFilter) => void
  onClose: () => void
  onRetryFailed: (session: ImportTaskSession) => void | Promise<void>
  onRetryItem: (session: ImportTaskSession, item: ImportTaskItem) => void | Promise<void>
  onExportJson: (session: ImportTaskSession) => void | Promise<void>
  onExportCsv: (session: ImportTaskSession, items: ImportTaskItem[]) => void | Promise<void>
}

// 中文注释：是什么：ImportReportDialog 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function ImportReportDialog({
  busy,
  session,
  filter,
  search,
  items,
  visibleItems,
  counts,
  ocrQualityText,
  virtualEnabled,
  virtualBefore,
  virtualAfter,
  virtualContainerRef,
  onSearchChange,
  onFilterChange,
  onClose,
  onRetryFailed,
  onRetryItem,
  onExportJson,
  onExportCsv,
}: ImportReportDialogProps) {
  return (
    <section
      className="import-report-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="导入报告"
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
    >
      <div className="import-report-dialog">
        <header className="import-report-header">
          <div>
            <span className="eyebrow">导入报告</span>
            <strong>{session.sourceFileName || `导入任务 ${session.id}`}</strong>
            <small>
              {importTaskStatusLabel(session.status)} · 成功 {session.savedCount} · 跳过 {session.skippedCount} · 失败 {session.failedCount}
            </small>
          </div>
          <div className="button-row">
            {session.failedCount ? (
              <NativeButton className="native-action-button" onClick={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                () => onRetryFailed(session)} disabled={busy}>
                <RefreshCw size={17} />
                <span>重试失败</span>
              </NativeButton>
            ) : null}
            <NativeButton className="native-action-button" onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onExportJson(session)}>
              <Download size={17} />
              <span>JSON</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onExportCsv(session, items)}>
              <Download size={17} />
              <span>CSV</span>
            </NativeButton>
            <NativeButton className="native-icon-action" title="关闭" onClick={onClose}>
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
          <label className="search-box">
            <Search size={17} />
            <NativeTextField
              value={search}
              onChange={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (event) => onSearchChange(event.target.value)}
              placeholder="搜索来源、页码、错误或标题"
            />
          </label>
          <NativeMenu
            className="filter-select"
            value={filter}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
        <div
          className={virtualEnabled ? 'import-report-list virtualized' : 'import-report-list'}
          ref={virtualContainerRef}
        >
          {virtualBefore ? <div className="import-report-spacer" style={{ height: virtualBefore }} /> : null}
          {items.length ? visibleItems.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
              {item.status === 'failed' ? (
                <NativeButton className="native-action-button" onClick={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onRetryItem(session, item)} disabled={busy}>
                  <RefreshCw size={15} />
                  <span>重试此项</span>
                </NativeButton>
              ) : null}
              {item.errorMessage ? <p role="alert">{item.errorMessage}</p> : item.textPreview ? <p>{item.textPreview}</p> : null}
            </article>
          )) : (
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
                    /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
          {virtualAfter ? <div className="import-report-spacer" style={{ height: virtualAfter }} /> : null}
        </div>
      </div>
    </section>
  )
}
