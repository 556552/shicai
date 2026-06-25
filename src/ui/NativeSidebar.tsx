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

export function NativeSidebar({ children, className, label, ...props }: NativeSidebarProps) {
  return (
    <aside className={nativeClassNames('native-sidebar', className)} aria-label={label} {...props}>
      {children}
    </aside>
  )
}

export function NativeSidebarSection({ children, className, title, ...props }: NativeSidebarSectionProps) {
  return (
    <section className={nativeClassNames('native-sidebar-section', className)} {...props}>
      {title ? <header className="native-sidebar-section-title">{title}</header> : null}
      {children}
    </section>
  )
}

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
