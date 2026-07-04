import { type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

export type NativeSidebarProps = HTMLAttributes<HTMLElement> & {
  label?: string
}

export type NativeSidebarSectionProps = HTMLAttributes<HTMLElement> & {
  title?: ReactNode
}

export type NativeSidebarRowProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean
  count?: ReactNode
  icon?: ReactNode
  label: ReactNode
  meta?: ReactNode
}

// 中文注释：是什么：NativeSidebar 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeSidebar({ children, className, label, ...props }: NativeSidebarProps) {
  return (
    <aside className={nativeClassNames('native-sidebar', className)} aria-label={label} {...props}>
      {children}
    </aside>
  )
}

// 中文注释：是什么：NativeSidebarSection 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeSidebarSection({ children, className, title, ...props }: NativeSidebarSectionProps) {
  return (
    <section className={nativeClassNames('native-sidebar-section', className)} {...props}>
      {title ? <header className="native-sidebar-section-title">{title}</header> : null}
      {children}
    </section>
  )
}

// 中文注释：是什么：NativeSidebarRow 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function NativeSidebarRow({
  active = false,
  className,
  count,
  icon,
  label,
  meta,
  type = 'button',
  ...props
}: NativeSidebarRowProps) {
  return (
    <button
      aria-current={active ? 'page' : undefined}
      className={nativeClassNames('native-sidebar-row', active && 'active', className)}
      type={type}
      {...props}
    >
      {icon ? <span className="native-sidebar-row-icon">{icon}</span> : null}
      <span className="native-sidebar-row-main">
        <span>{label}</span>
        {meta ? <small>{meta}</small> : null}
      </span>
      {count ? <span className="native-sidebar-row-count">{count}</span> : null}
    </button>
  )
}
