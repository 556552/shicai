import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeToolbarProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  after?: ReactNode
  before?: ReactNode
  subtitle?: ReactNode
  title?: ReactNode
}

// 中文注释：是什么：NativeToolbar 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeToolbar({
  after,
  before,
  children,
  className,
  role = 'toolbar',
  subtitle,
  title,
  ...props
}: NativeToolbarProps) {
  return (
    <div className={nativeClassNames('native-toolbar', className)} role={role} {...props}>
      {before ? <div className="native-toolbar-before">{before}</div> : null}
      {title || subtitle ? (
        <div className="native-toolbar-title">
          {title ? <strong>{title}</strong> : null}
          {subtitle ? <small>{subtitle}</small> : null}
        </div>
      ) : null}
      {children ? <div className="native-toolbar-content">{children}</div> : null}
      {after ? <div className="native-toolbar-after">{after}</div> : null}
    </div>
  )
}
