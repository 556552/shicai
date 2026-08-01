import { FileText } from 'lucide-react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { DialogPortal, NativeButton, NativeEmptyState, NativeSheet } from '../ui/native'
import { ImportTaskPanel, type ImportTaskPanelProps } from './importTaskPanel'

export type ImportTasksSheetProps = {
  statusOk: boolean
  tasks: ImportTaskPanelProps
  onClose: () => void
  onOpenDocumentImport: (event: ReactMouseEvent<HTMLButtonElement>) => void
}

/**
 * 中文注释：导入任务面板。原为独立工作区页面，IA 减法后降级为素材库工具栏动词：
 * 导入不是目的地，进行中的任务由工具栏 pill 汇总、在这张 Sheet 里展开（参考 Safari 下载按钮）。
 * 任务列表复用 ImportTaskPanel，零改动。
 */
export function ImportTasksSheet({ statusOk, tasks, onClose, onOpenDocumentImport }: ImportTasksSheetProps) {
  const filtered = Boolean(tasks.searchTerm.trim())
  const empty = !tasks.sessions.length && !filtered
  return (
    <DialogPortal>
      <NativeSheet
        className="import-tasks-sheet"
        overlayClassName="import-tasks-sheet-overlay"
        label="导入任务"
        onClose={onClose}
      >
        <div className="import-tasks-sheet-actions">
          <NativeButton
            className="native-action-button primary"
            data-document-import-trigger
            type="button"
            onClick={onOpenDocumentImport}
            disabled={!statusOk || tasks.busy}
          >
            <FileText size={16} />
            <span>导入文档</span>
          </NativeButton>
        </div>
        {empty ? (
          <NativeEmptyState
            className="native-empty-state"
            icon={<FileText size={22} />}
            title="还没有导入任务"
            description="文件、网页 URL、图片和书签工具导入后，进度、报告、失败重试和回滚入口会显示在这里；目录监听在自动化中心配置。"
          />
        ) : (
          <ImportTaskPanel {...tasks} />
        )}
      </NativeSheet>
    </DialogPortal>
  )
}
