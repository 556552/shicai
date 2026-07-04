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

// 中文注释：是什么：moduleRowClass 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moduleRowClass 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function moduleRowClass(activeModule: WorkspaceModule, module: WorkspaceModule) {
  return activeModule === module ? 'module-nav-row active' : 'module-nav-row'
}

// 中文注释：是什么：WorkspaceNavigation 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
          onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onOpenModule('generator')}
        >
          <Shuffle size={20} />
          <strong>生成</strong>
          <small>{randomCandidateSummary}</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'history')}
          type="button"
          aria-current={activeModule === 'history' ? 'page' : undefined}
          onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onOpenModule('history')}
        >
          <History size={20} />
          <strong>历史</strong>
          <small>{historyTotal} 条</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'memory')}
          type="button"
          aria-current={activeModule === 'memory' ? 'page' : undefined}
          onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onOpenModule('memory')}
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
          onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onOpenModule('materials')}
        >
          <Layers size={20} />
          <strong>素材库</strong>
          <small>{materialTotalCount} 条素材</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'backgrounds')}
          type="button"
          aria-current={activeModule === 'backgrounds' ? 'page' : undefined}
          onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onOpenModule('backgrounds')}
        >
          <ImagePlus size={20} />
          <strong>背景库</strong>
          <small>{backgroundTotalCount} 张背景</small>
        </NativeButton>
        <NativeButton
          className={moduleRowClass(activeModule, 'imports')}
          type="button"
          aria-current={activeModule === 'imports' ? 'page' : undefined}
          onClick={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onOpenModule('imports')}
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

// 中文注释：是什么：WorkspaceSystemButton 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function WorkspaceSystemButton({
  busy,
  triggerRef,
  onOpen,
}: WorkspaceSystemButtonProps) {
  return (
    <div className="sidebar-system-launcher">
      <NativeButton
        className="native-action-button sidebar-system-button"
        ref={triggerRef}
        type="button"
        title="MySQL 与运维设置"
        aria-label="打开 MySQL 与运维设置"
        onClick={onOpen}
        disabled={busy}
      >
        <Settings size={20} />
        <span>设置 / 运维</span>
      </NativeButton>
    </div>
  )
}
