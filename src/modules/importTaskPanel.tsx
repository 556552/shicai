import { FileText, Pause, RefreshCw, Search, Trash2, X } from 'lucide-react'
import {
  IMPORT_CLEANUP_SCOPES,
  IMPORT_PRIORITY_OPTIONS,
  importPriorityLabel,
  importTaskStatusLabel,
  normalizedImportPriority,
  type ImportCleanupScope,
  type ImportTaskSession,
} from './appSupport'
import { formatDisplayDateTime, type DisplayClockDriver } from './displayDateTime'
import {
  BufferedSearchField,
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeProgressBar,
} from '../ui/native'

export type ImportTaskPanelProps = {
  clockDriver?: DisplayClockDriver
  sessions: ImportTaskSession[]
  runningCount: number
  recentCount: number
  searchTerm: string
  cleanupScope: ImportCleanupScope
  busy: boolean
  onSearchTermChange: (value: string) => void
  onCleanupScopeChange: (scope: ImportCleanupScope) => void
  onCleanup: () => void
  onRefresh: () => void
  onPriorityChange: (session: ImportTaskSession, priority: number) => void
  onResume: (session: ImportTaskSession) => void
  onPause: (session: ImportTaskSession) => void
  onCancel: (session: ImportTaskSession) => void
  onRetryFailed: (session: ImportTaskSession) => void
  onOpenReport: (session: ImportTaskSession) => void
  onOpenTargetGroup: (session: ImportTaskSession) => void
  onRollback: (session: ImportTaskSession) => void
}

export function ImportTaskPanel({
  clockDriver,
  sessions,
  runningCount,
  recentCount,
  searchTerm,
  cleanupScope,
  busy,
  onSearchTermChange,
  onCleanupScopeChange,
  onCleanup,
  onRefresh,
  onPriorityChange,
  onResume,
  onPause,
  onCancel,
  onRetryFailed,
  onOpenReport,
  onOpenTargetGroup,
  onRollback,
}: ImportTaskPanelProps) {
  if (!sessions.length && !searchTerm.trim()) return null

  return (
    <section className="import-task-panel" aria-label="导入任务中心">
      <div className="import-task-panel-head">
        <strong>导入任务</strong>
        <small>活动 {runningCount} · 最近 {recentCount}</small>
        <BufferedSearchField
          fieldClassName="search-box compact-search"
          value={searchTerm}
          onValueChange={onSearchTermChange}
          placeholder="搜索任务、来源、页码"
          disabled={busy}
        />
        <NativeMenu
          className="filter-select import-cleanup-select"
          value={cleanupScope}
          onChange={
            (event) => onCleanupScopeChange(event.target.value as ImportCleanupScope)}
          disabled={busy}
          title="清理范围"
        >
          {Object.entries(IMPORT_CLEANUP_SCOPES).map(
            ([value, config]) => (
            <option value={value} key={value}>{config.label}</option>
          ))}
        </NativeMenu>
        <NativeButton className="native-icon-action compact" title="批量清理任务" onClick={onCleanup} disabled={busy}>
          清理
        </NativeButton>
        <NativeButton className="native-icon-action compact" title="刷新任务" onClick={onRefresh} disabled={busy}>
          刷新
        </NativeButton>
      </div>
      <div className="import-task-list">
        {sessions.length ? sessions.map(
          (session) => {
          const targetGroupLabel = importTaskTargetGroupLabel(session)
          return (
            <article className="import-task-item" data-status={session.status} key={session.id}>
              <div>
                <strong>{session.sourceFileName || `导入任务 ${session.id}`}</strong>
                <small>
                  {importTaskStatusLabel(session.status)} · {session.savedCount}/{session.totalCount}
                  {targetGroupLabel ? ` · 入库 ${targetGroupLabel}` : ''}
                  {` · ${importPriorityLabel(session.priority)}`}
                  {session.failedCount ? ` · 失败 ${session.failedCount}` : ''}
                  {session.skippedCount ? ` · 跳过 ${session.skippedCount}` : ''}
                </small>
                <small>
                  更新 {formatDisplayDateTime(session.updatedAt, clockDriver)}
                  {session.retryCount ? ` · 重试 ${session.retryCount}` : ''}
                  {session.heartbeatAt ? ` · 心跳 ${session.heartbeatAt}` : ''}
                </small>
                {session.errorMessage ? <small role="alert">{session.errorMessage}</small> : null}
                <NativeProgressBar aria-label="导入进度" value={(session.savedCount + session.skippedCount) / Math.max(1, session.totalCount)} />
              </div>
              <div className="button-row">
                <NativeMenu
                  className="filter-select import-priority-select"
                  value={normalizedImportPriority(session.priority)}
                  onChange={
                    (event) => onPriorityChange(session, Number(event.target.value))}
                  disabled={busy || session.status === 'completed' || session.status === 'rolled_back'}
                  title="队列优先级"
                >
                  {IMPORT_PRIORITY_OPTIONS.map(
                    (option) => (
                    <option value={option.value} key={option.value}>{option.label}</option>
                  ))}
                </NativeMenu>
                {session.status === 'failed' || session.status === 'cancelled' || session.status === 'paused' ? (
                  <NativeButton className="native-action-button" onClick={
                    () => onResume(session)} disabled={busy}>
                    <RefreshCw size={15} />
                    <span>后台运行</span>
                  </NativeButton>
                ) : null}
                {session.status === 'queued' || session.status === 'running' || session.status === 'preparing' ? (
                  <NativeButton className="native-action-button" onClick={
                    () => onPause(session)} disabled={busy}>
                    <Pause size={15} />
                    <span>暂停</span>
                  </NativeButton>
                ) : null}
                {session.status === 'queued' || session.status === 'running' || session.status === 'preparing' ? (
                  <NativeButton className="native-action-button" onClick={
                    () => onCancel(session)} disabled={busy}>
                    <X size={15} />
                    <span>取消</span>
                  </NativeButton>
                ) : null}
                {session.failedCount && ['failed', 'paused', 'cancelled'].includes(session.status) ? (
                  <NativeButton className="native-action-button" onClick={
                    () => onRetryFailed(session)} disabled={busy}>
                    <RefreshCw size={15} />
                    <span>重试失败</span>
                  </NativeButton>
                ) : null}
                <NativeButton className="native-action-button import-task-report-action" onClick={
                  () => onOpenReport(session)} disabled={busy}>
                  <FileText size={15} />
                  <span>报告</span>
                </NativeButton>
                {session.savedCount > 0 && session.targetGroupId ? (
                  <NativeButton className="native-action-button import-task-view-action" onClick={
                    () => onOpenTargetGroup(session)} disabled={busy}>
                    <Search size={15} />
                    <span>查看素材</span>
                  </NativeButton>
                ) : null}
                {session.savedCount ? (
                  <NativeButton className="native-action-button danger-text import-task-rollback-action" onClick={
                    () => onRollback(session)} disabled={busy}>
                    <Trash2 size={15} />
                    <span>撤回</span>
                  </NativeButton>
                ) : null}
              </div>
            </article>
          )
        }) : (
          <NativeEmptyState
            className="native-empty-state"
            icon={<Search size={20} />}
            title="没有匹配的导入任务"
            description="可以清空搜索条件，或刷新后台任务状态。"
            action={(
              <div className="button-row">
                <NativeButton className="native-action-button" type="button" onClick={
                  () => onSearchTermChange('')} disabled={busy || !searchTerm.trim()}>
                  <X size={15} />
                  <span>清空搜索</span>
                </NativeButton>
                <NativeButton className="native-action-button" type="button" onClick={onRefresh} disabled={busy}>
                  <RefreshCw size={15} />
                  <span>刷新任务</span>
                </NativeButton>
              </div>
            )}
          />
        )}
      </div>
    </section>
  )
}

function importTaskTargetGroupLabel(session: ImportTaskSession) {
  if (session.targetGroupName) return session.targetGroupName
  if (session.targetGroupId) return `素材库 ${session.targetGroupId}`
  return ''
}
