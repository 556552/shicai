import { type HTMLAttributes, type ReactNode, type Ref } from 'react'
import { SiteComplianceFooter } from '../modules/siteCompliance'
import { nativeClassNames } from './nativeClassNames'

type AppShellProps = HTMLAttributes<HTMLElement>

type AppToolbarProps = HTMLAttributes<HTMLElement>

type WorkspaceProps = HTMLAttributes<HTMLElement> & {
  ref?: Ref<HTMLElement>
}

type PaneProps = HTMLAttributes<HTMLElement>

type MobileTabItem<T extends string> = {
  hasPopup?: 'dialog'
  onIntent?: () => void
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

/** 主内容区的锚点。跳过链接与 Workspace 共用这个 id，两处必须一致。 */
export const APP_MAIN_CONTENT_ID = 'app-main-content'

export function AppShell({ children, className, ...props }: AppShellProps) {
  return (
    <main className={nativeClassNames('app-shell app-native-shell', className)} {...props}>
      {/* 键盘与读屏用户否则每次进页面都要先穿过顶栏和侧栏才能到正文。平时不可见，获得焦点时滑出。 */}
      <a className="skip-link" href={`#${APP_MAIN_CONTENT_ID}`}>跳到主内容</a>
      {children}
      <SiteComplianceFooter />
    </main>
  )
}

export function AppToolbar({ children, className, ...props }: AppToolbarProps) {
  return (
    <header className={nativeClassNames('topbar app-toolbar', className)} data-tauri-drag-region {...props}>
      {children}
    </header>
  )
}

export function Workspace({ children, className, id = APP_MAIN_CONTENT_ID, ref, ...props }: WorkspaceProps) {
  return (
    <section ref={ref} id={id} className={nativeClassNames('workspace app-workspace', className)} tabIndex={-1} {...props}>
      {children}
    </section>
  )
}

export function LibrarySidebar({ children, className, ...props }: PaneProps) {
  return (
    <aside className={nativeClassNames('library-sidebar', className)} aria-label="侧栏导航" {...props}>
      {children}
    </aside>
  )
}

export function ContentPane({ children, className, ...props }: PaneProps) {
  return (
    <section className={nativeClassNames('native-panel material-panel content-pane', className)} {...props}>
      {children}
    </section>
  )
}

export function InspectorPane({ children, className, ...props }: PaneProps) {
  return (
    <aside className={nativeClassNames('native-panel side-panel inspector-pane', className)} aria-label="检查器" {...props}>
      {children}
    </aside>
  )
}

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
        (item) => (
        <button
          aria-current={activeValue === item.value ? 'page' : undefined}
          aria-haspopup={item.hasPopup}
          className={activeValue === item.value ? 'mobile-nav-item active' : 'mobile-nav-item'}
          data-mobile-tab-value={item.value}
          key={item.value}
          onPointerDown={item.onIntent}
          onFocus={item.onIntent}
          onClick={(event) => {
            // Safari 触摸按钮时不一定聚焦，弹层挂载前先为它保留入口。
            if (item.hasPopup) event.currentTarget.focus({ preventScroll: true })
            onChange(item.value)
          }}
          type="button"
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  )
}
