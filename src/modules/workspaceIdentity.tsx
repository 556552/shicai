import { Brain, History, ImagePlus, Layers, Shuffle, Upload, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { WorkspaceModule } from './workspaceShell'

const WORKSPACE_ICONS: Record<WorkspaceModule, LucideIcon> = {
  generator: Shuffle,
  materials: Layers,
  history: History,
  memory: Brain,
  backgrounds: ImagePlus,
  imports: Upload,
}

const WORKSPACE_ICON_SIZES = {
  compact: 15,
  navigation: 18,
  card: 20,
  page: 22,
  empty: 24,
} as const

export type WorkspaceIconSize = keyof typeof WORKSPACE_ICON_SIZES

export type WorkspaceIconProps = {
  className?: string
  module: WorkspaceModule
  size?: WorkspaceIconSize
}

/** Keeps workspace symbols visually consistent while their semantic color comes from CSS tokens. */
export function WorkspaceIcon({ className = '', module, size = 'navigation' }: WorkspaceIconProps) {
  const Icon = WORKSPACE_ICONS[module]
  const classNames = ['workspace-identity-icon', `workspace-identity-${module}`, `workspace-identity-${size}`, className]
    .filter(Boolean)
    .join(' ')

  return (
    <span className={classNames} aria-hidden="true">
      <Icon size={WORKSPACE_ICON_SIZES[size]} strokeWidth={1.9} />
    </span>
  )
}

export type WorkspacePageHeaderProps = {
  actions?: ReactNode
  className?: string
  description: ReactNode
  eyebrow: ReactNode
  module: WorkspaceModule
  title: ReactNode
}

export function WorkspacePageHeader({
  actions,
  className = '',
  description,
  eyebrow,
  module,
  title,
}: WorkspacePageHeaderProps) {
  const classNames = ['module-page-header', 'workspace-page-header', `workspace-page-header-${module}`, className]
    .filter(Boolean)
    .join(' ')

  return (
    <header className={classNames}>
      <div className="workspace-page-identity">
        <WorkspaceIcon module={module} size="page" />
        <div className="workspace-page-header-copy">
          <span className="eyebrow">{eyebrow}</span>
          {typeof title === 'string' || typeof title === 'number'
            ? <strong>{title}</strong>
            : <div className="workspace-page-header-title">{title}</div>}
          <small>{description}</small>
        </div>
      </div>
      {actions ? <div className="workspace-page-header-actions">{actions}</div> : null}
    </header>
  )
}

export type WorkspaceMetric = {
  label: ReactNode
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info'
  value: ReactNode
}

export type WorkspaceMetricStripProps = {
  ariaLabel: string
  className?: string
  items: WorkspaceMetric[]
}

export function WorkspaceMetricStrip({ ariaLabel, className = '', items }: WorkspaceMetricStripProps) {
  const classNames = ['module-page-summary', 'workspace-metric-strip', className].filter(Boolean).join(' ')

  return (
    <div className={classNames} aria-label={ariaLabel}>
      {items.map((item, index) => (
        <span data-tone={item.tone ?? 'neutral'} key={index}>
          <small>{item.label}</small>
          <strong>{item.value}</strong>
        </span>
      ))}
    </div>
  )
}

export type WorkspacePageOverviewProps = WorkspacePageHeaderProps & {
  summary: WorkspaceMetricStripProps
}

/** Couples the shared page identity and metrics so core workspaces keep the same hierarchy. */
export function WorkspacePageOverview({ summary, ...header }: WorkspacePageOverviewProps) {
  return (
    <>
      <WorkspacePageHeader {...header} />
      <WorkspaceMetricStrip {...summary} />
    </>
  )
}
