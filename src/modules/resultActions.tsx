import { Copy, Download, ListPlus, Maximize2, MoreHorizontal, Pencil, Save } from 'lucide-react'
import { useState } from 'react'
import { NativeButton, NativePopover } from '../ui/native'

type ResultActionsProps = {
  canPersist: boolean
  onCopy: () => void | Promise<void>
  onCreateLibrary: () => void | Promise<void>
  onEdit: () => void
  onExport: () => void | Promise<void>
  onFullscreen: () => void
  onSave: () => void | Promise<void>
}

/** 次要结果管理按需展开，避免工具长期抢占阅读注意力。 */
export function ResultActions({ canPersist, onCopy, onCreateLibrary, onEdit, onExport, onFullscreen, onSave }: ResultActionsProps) {
  const [open, setOpen] = useState(false)

  function run(action: () => void | Promise<void>) {
    setOpen(false)
    void action()
  }

  return (
    <div className="button-row result-actions">
      <NativeButton className="native-icon-action" data-testid="generation-fullscreen" title="全屏预览" onClick={onFullscreen}>
        <Maximize2 size={18} />
      </NativeButton>
      <NativeButton className="native-icon-action" title="复制" onClick={() => void onCopy()}>
        <Copy size={18} />
      </NativeButton>
      <span
        className="result-more-anchor"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
        }}
      >
        <NativePopover
          open={open}
          placement="bottom-end"
          aria-label="更多结果操作"
          anchor={(
            <NativeButton className="native-icon-action" type="button" title="更多结果操作" aria-label="更多结果操作" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              <MoreHorizontal size={18} />
            </NativeButton>
          )}
        >
          <div className="result-actions-menu">
            <NativeButton type="button" onClick={() => run(onEdit)}><Pencil size={16} /><span>编辑结果</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onExport)}><Download size={16} /><span>导出</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onSave)} disabled={!canPersist}><Save size={16} /><span>保存结果集</span></NativeButton>
            <NativeButton type="button" onClick={() => run(onCreateLibrary)} disabled={!canPersist}><ListPlus size={16} /><span>创建素材库</span></NativeButton>
          </div>
        </NativePopover>
      </span>
    </div>
  )
}
