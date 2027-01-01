import type { MouseEvent as ReactMouseEvent } from 'react'
import { DialogPortal, NativeButton, NativeEmptyState, NativeDialog } from '../ui/native'
import '../styles/apple-import-tasks.css'
import { ImportTaskPanel, type ImportTaskPanelProps } from './importTaskPanel'

export type ImportTasksSheetProps = {
  statusOk: boolean
  groupName?: string
  tasks: ImportTaskPanelProps
  onClose: () => void
  onOpenDocumentImport: (event: ReactMouseEvent<HTMLButtonElement>) => void
}

/** 文档导入和任务列表共用入口；桌面用居中对话框，列表继续复用任务面板。 */
export function ImportTasksSheet({ statusOk, groupName, tasks, onClose, onOpenDocumentImport }: ImportTasksSheetProps) {
  const filtered = Boolean(tasks.searchTerm.trim())
  const empty = !tasks.sessions.length && !filtered
  // 无任务时把唯一的新建入口放在提示下方，列表状态仍保留顶部操作。
  const createAction = (
    <div className="import-task-actions">
      <NativeButton
        className="native-action-button primary"
        data-document-import-trigger
        type="button"
        onClick={onOpenDocumentImport}
        disabled={!statusOk || tasks.busy}
      >
        新建导入
      </NativeButton>
    </div>
  )
  return (
    <DialogPortal>
      <NativeDialog
        className="import-tasks-sheet"
        overlayClassName="import-tasks-sheet-overlay"
        label="导入任务"
        title="导入任务"
        description={groupName ? `当前素材库：${groupName}` : undefined}
        onClose={onClose}
      >
        {empty ? (
          <NativeEmptyState
            className="native-empty-state"
            icon={<span className="import-empty-file-icon" aria-hidden="true" />}
            title="还没有导入任务"
            description="点击“新建导入”添加文件或网页。"
            action={createAction}
          />
        ) : (
          <>
            {createAction}
            <ImportTaskPanel {...tasks} />
          </>
        )}
      </NativeDialog>
    </DialogPortal>
  )
}
