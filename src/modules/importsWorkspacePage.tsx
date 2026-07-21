import { FileText } from 'lucide-react'
import { NativeButton, NativeEmptyState } from '../ui/native'
import { ImportTaskPanel, type ImportTaskPanelProps } from './importTaskPanel'
import { WorkspaceIcon, WorkspacePageOverview } from './workspaceIdentity'

export type ImportsWorkspacePageProps = ImportTaskPanelProps & {
  hasLiveSession: boolean
  onOpenDocumentImport: () => void
  statusOk: boolean
}

export function ImportsWorkspacePage({
  hasLiveSession,
  onOpenDocumentImport,
  statusOk,
  ...tasks
}: ImportsWorkspacePageProps) {
  const filtered = Boolean(tasks.searchTerm.trim())
  const firstRun = !filtered && tasks.runningCount === 0 && tasks.recentCount === 0 && tasks.sessions.length === 0
  return (
    <section className="workspace-module-page import-workspace-page">
      <WorkspacePageOverview
        module="imports"
        eyebrow="导入队列"
        title="导入任务"
        description={`活动 ${tasks.runningCount} · 最近 ${tasks.recentCount}`}
        actions={firstRun ? null : (
          <NativeButton className="native-action-button primary" data-document-import-trigger type="button" onClick={onOpenDocumentImport} disabled={!statusOk || tasks.busy}>
            <FileText size={16} />
            <span>导入文档</span>
          </NativeButton>
        )}
        summary={{ ariaLabel: '导入任务摘要', hidden: firstRun, items: [
          { label: '活动任务', value: tasks.runningCount, tone: tasks.runningCount ? 'info' : 'neutral' },
          { label: '最近任务', value: tasks.recentCount },
          { label: filtered ? '筛选结果' : '当前展示', value: tasks.sessions.length },
          { label: '队列状态', value: hasLiveSession ? '自动刷新' : '空闲', tone: hasLiveSession ? 'success' : 'neutral' },
        ] }}
      />
      {tasks.sessions.length || filtered ? (
        <ImportTaskPanel {...tasks} />
      ) : (
        <NativeEmptyState
          className="native-empty-state"
          icon={<WorkspaceIcon module="imports" size="empty" />}
          title="还没有导入任务"
          description="导入 Markdown / PDF 或图片后，任务进度、报告和回滚入口会显示在这里。"
          action={(
            <NativeButton className="native-action-button primary" data-document-import-trigger type="button" onClick={onOpenDocumentImport} disabled={!statusOk || tasks.busy}>
              <FileText size={16} />
              <span>导入文档</span>
            </NativeButton>
          )}
        />
      )}
    </section>
  )
}
