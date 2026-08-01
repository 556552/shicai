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

export function AppShell({ children, className, ...props }: AppShellProps) {
  return (
    <main className={nativeClassNames('app-shell app-native-shell', className)} {...props}>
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

export function Workspace({ children, className, ref, ...props }: WorkspaceProps) {
  return (
    <section ref={ref} className={nativeClassNames('workspace app-workspace', className)} {...props}>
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
          className={activeValue === item.value ? 'mobile-nav-item active' : 'mobile-nav-item'}
          data-mobile-tab-value={item.value}
          key={item.value}
          onClick={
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
