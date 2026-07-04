import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeEmptyStateProps = HTMLAttributes<HTMLDivElement> & {
  action?: ReactNode
  description?: ReactNode
  icon?: ReactNode
  title: ReactNode
}

// 中文注释：是什么：NativeEmptyState 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeEmptyState({
  action,
  className,
  description,
  icon,
  title,
  ...props
}: NativeEmptyStateProps) {
  return (
    <div className={nativeClassNames('native-empty-state', className)} {...props}>
      {icon ? <div className="native-empty-state-icon">{icon}</div> : null}
      <strong>{title}</strong>
      {description ? <p>{description}</p> : null}
      {action ? <div className="native-empty-state-action">{action}</div> : null}
    </div>
  )
}
