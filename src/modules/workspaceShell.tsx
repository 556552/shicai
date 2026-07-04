import { Brain, History, ImagePlus, Layers, Settings, Shuffle, Upload } from 'lucide-react'
import type { Ref } from 'react'
import { NativeButton } from '../ui/native'

export type WorkspaceModule = 'generator' | 'history' | 'memory' | 'materials' | 'backgrounds' | 'imports'

export type WorkspaceNavigationProps = {
  activeModule: WorkspaceModule
  randomCandidateSummary: string
  historyTotal: number
  memoryDueCount: number
  materialTotalCount: number
  backgroundTotalCount: number
  runningImportCount: number
  onOpenModule: (module: WorkspaceModule) => void
}

function moduleRowClass(activeModule: WorkspaceModule, module: WorkspaceModule) {
  return activeModule === module ? 'module-nav-row active' : 'module-nav-row'
}

export function WorkspaceNavigation({
  activeModule,
  randomCandidateSummary,
  historyTotal,
  memoryDueCount,
  materialTotalCount,
  backgroundTotalCount,
  runningImportCount,
  onOpenModule,
}: WorkspaceNavigationProps) {
  return (
    <nav className="workspace-module-nav" aria-label="工作区模块">
      <div className="module-nav-group">
        <span>功能</span>
        <NativeButton
          className={moduleRowClass(activeModule, 'generator')}
          type="button"
          aria-current={activeModule === 'generator' ? 'page' : undefined}
          onClick={() => onOpenModule('generator')}
        >
          <Shuffle size={20} />
          <strong>生成</strong>
          <small>{randomCandidateSummary}</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'history')}
          type="button"
          aria-current={activeModule === 'history' ? 'page' : undefined}
          onClick={() => onOpenModule('history')}
        >
          <History size={20} />
          <strong>历史</strong>
          <small>{historyTotal} 条</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'memory')}
          type="button"
          aria-current={activeModule === 'memory' ? 'page' : undefined}
          onClick={() => onOpenModule('memory')}
        >
          <Brain size={20} />
          <strong>记忆</strong>
          <small>{memoryDueCount} 待复习</small>
        </NativeButton>
      </div>
      <div className="module-nav-group">
        <span>资料库</span>
        <NativeButton
          className={moduleRowClass(activeModule, 'materials')}
          type="button"
          aria-current={activeModule === 'materials' ? 'page' : undefined}
          onClick={() => onOpenModule('materials')}
        >
          <Layers size={20} />
          <strong>素材库</strong>
          <small>{materialTotalCount} 条素材</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'backgrounds')}
          type="button"
          aria-current={activeModule === 'backgrounds' ? 'page' : undefined}
          onClick={() => onOpenModule('backgrounds')}
        >
          <ImagePlus size={20} />
          <strong>背景库</strong>
          <small>{backgroundTotalCount} 张背景</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'imports')}
          type="button"
          aria-current={activeModule === 'imports' ? 'page' : undefined}
          onClick={() => onOpenModule('imports')}
        >
          <Upload size={20} />
          <strong>导入任务</strong>
          <small>活动 {runningImportCount}</small>
        </NativeButton>
      </div>
    </nav>
  )
}

export type WorkspaceSystemButtonProps = {
  busy: boolean
  triggerRef: Ref<HTMLButtonElement>
  onOpen: () => void
}

export function WorkspaceSystemButton({
  busy,
  triggerRef,
  onOpen,
}: WorkspaceSystemButtonProps) {
  return (
    <div className="sidebar-system-launcher">
      <NativeButton
        className="native-icon-action sidebar-system-button"
        ref={triggerRef}
        type="button"
        title="MySQL 与运维设置"
        aria-label="打开 MySQL 与运维设置"
        onClick={onOpen}
        disabled={busy}
      >
        <Settings size={20} />
      </NativeButton>
    </div>
  )
}
