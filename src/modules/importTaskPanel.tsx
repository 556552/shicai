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
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeTextField
} from '../ui/native'

export type ImportTaskPanelProps = {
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

// 中文注释：是什么：ImportTaskPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function ImportTaskPanel({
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
        <label className="search-box compact-search">
          <Search size={15} />
          <NativeTextField
            value={searchTerm}
            onChange={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => onSearchTermChange(event.target.value)}
            placeholder="搜索任务、来源、页码"
            disabled={busy}
          />
        </label>
        <NativeMenu
          className="filter-select import-cleanup-select"
          value={cleanupScope}
          onChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => onCleanupScopeChange(event.target.value as ImportCleanupScope)}
          disabled={busy}
          title="清理范围"
        >
          {Object.entries(IMPORT_CLEANUP_SCOPES).map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            ([value, config]) => (
            <option value={value} key={value}>{config.label}</option>
          ))}
        </NativeMenu>
        <NativeButton className="native-icon-action compact" title="批量清理任务" onClick={onCleanup} disabled={busy}>
          <Trash2 size={14} />
        </NativeButton>
        <NativeButton className="native-icon-action compact" title="刷新任务" onClick={onRefresh} disabled={busy}>
          <RefreshCw size={14} />
        </NativeButton>
      </div>
      <div className="import-task-list">
        {sessions.length ? sessions.map(
          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
          (session) => {
          const targetGroupLabel = importTaskTargetGroupLabel(session)
          return (
            <article className="import-task-item" key={session.id}>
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
                  更新 {session.updatedAt}
                  {session.retryCount ? ` · 重试 ${session.retryCount}` : ''}
                  {session.heartbeatAt ? ` · 心跳 ${session.heartbeatAt}` : ''}
                </small>
                {session.errorMessage ? <small role="alert">{session.errorMessage}</small> : null}
                <progress value={session.savedCount + session.skippedCount} max={Math.max(1, session.totalCount)} />
              </div>
              <div className="button-row">
                <NativeMenu
                  className="filter-select import-priority-select"
                  value={normalizedImportPriority(session.priority)}
                  onChange={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (event) => onPriorityChange(session, Number(event.target.value))}
                  disabled={busy || session.status === 'completed' || session.status === 'rolled_back'}
                  title="队列优先级"
                >
                  {IMPORT_PRIORITY_OPTIONS.map(
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (option) => (
                    <option value={option.value} key={option.value}>{option.label}</option>
                  ))}
                </NativeMenu>
                {session.status === 'failed' || session.status === 'cancelled' || session.status === 'paused' ? (
                  <NativeButton className="native-action-button" onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => onResume(session)} disabled={busy}>
                    <RefreshCw size={15} />
                    <span>后台运行</span>
                  </NativeButton>
                ) : null}
                {session.status === 'queued' || session.status === 'running' || session.status === 'preparing' ? (
                  <NativeButton className="native-action-button" onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => onPause(session)} disabled={busy}>
                    <Pause size={15} />
                    <span>暂停</span>
                  </NativeButton>
                ) : null}
                {session.status === 'queued' || session.status === 'running' || session.status === 'preparing' ? (
                  <NativeButton className="native-action-button danger-text" onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => onCancel(session)} disabled={busy}>
                    <X size={15} />
                    <span>取消</span>
                  </NativeButton>
                ) : null}
                {session.failedCount ? (
                  <NativeButton className="native-action-button" onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => onRetryFailed(session)} disabled={busy}>
                    <RefreshCw size={15} />
                    <span>重试失败</span>
                  </NativeButton>
                ) : null}
                <NativeButton className="native-action-button" onClick={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  () => onOpenReport(session)} disabled={busy}>
                  <FileText size={15} />
                  <span>报告</span>
                </NativeButton>
                {session.savedCount > 0 && session.targetGroupId ? (
                  <NativeButton className="native-action-button" onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => onOpenTargetGroup(session)} disabled={busy}>
                    <Search size={15} />
                    <span>查看素材</span>
                  </NativeButton>
                ) : null}
                {session.savedCount ? (
                  <NativeButton className="native-action-button danger-text" onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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

// 中文注释：是什么：importTaskTargetGroupLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importTaskTargetGroupLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importTaskTargetGroupLabel(session: ImportTaskSession) {
  if (session.targetGroupName) return session.targetGroupName
  if (session.targetGroupId) return `素材库 ${session.targetGroupId}`
  return ''
}
