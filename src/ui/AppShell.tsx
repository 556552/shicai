import { type HTMLAttributes, type ReactNode } from 'react'
import { nativeClassNames } from './nativeClassNames'

type AppShellProps = HTMLAttributes<HTMLElement>

type AppToolbarProps = HTMLAttributes<HTMLElement>

type WorkspaceProps = HTMLAttributes<HTMLElement>

type PaneProps = HTMLAttributes<HTMLElement>

type MobileTabItem<T extends string> = {
  icon?: ReactNode
  label: ReactNode
  value: T
}

type MobileTabBarProps<T extends string> = Omit<HTMLAttributes<HTMLElement>, 'onChange'> & {
  activeValue: T
  items: MobileTabItem<T>[]
  label?: string
  onChange: (value: T) => void
}

// 中文注释：是什么：AppShell 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function AppShell({ children, className, ...props }: AppShellProps) {
  return (
    <main className={nativeClassNames('app-shell app-native-shell', className)} {...props}>
      {children}
    </main>
  )
}

// 中文注释：是什么：AppToolbar 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function AppToolbar({ children, className, ...props }: AppToolbarProps) {
  return (
    <header className={nativeClassNames('topbar app-toolbar', className)} {...props}>
      {children}
    </header>
  )
}

// 中文注释：是什么：Workspace 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function Workspace({ children, className, ...props }: WorkspaceProps) {
  return (
    <section className={nativeClassNames('workspace app-workspace', className)} {...props}>
      {children}
    </section>
  )
}

// 中文注释：是什么：LibrarySidebar 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function LibrarySidebar({ children, className, ...props }: PaneProps) {
  return (
    <aside className={nativeClassNames('library-sidebar', className)} {...props}>
      {children}
    </aside>
  )
}

// 中文注释：是什么：ContentPane 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function ContentPane({ children, className, ...props }: PaneProps) {
  return (
    <section className={nativeClassNames('native-panel material-panel content-pane', className)} {...props}>
      {children}
    </section>
  )
}

// 中文注释：是什么：InspectorPane 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function InspectorPane({ children, className, ...props }: PaneProps) {
  return (
    <aside className={nativeClassNames('native-panel side-panel inspector-pane', className)} {...props}>
      {children}
    </aside>
  )
}

// 中文注释：是什么：MobileTabBar 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MobileTabBar<T extends string>({
  activeValue,
  className,
  items,
  label = '手机页面',
  onChange,
  ...props
}: MobileTabBarProps<T>) {
  return (
    <nav className={nativeClassNames('mobile-nav mobile-tab-bar', className)} aria-label={label} {...props}>
      {items.map(
        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (item) => (
        <button
          aria-current={activeValue === item.value ? 'page' : undefined}
          className={activeValue === item.value ? 'mobile-nav-item active' : 'mobile-nav-item'}
          key={item.value}
          onClick={
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => onChange(item.value)}
          type="button"
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  )
}
