import generatorGlyph from '../assets/workspace/generator.svg'
import materialsGlyph from '../assets/workspace/materials.svg'
import historyGlyph from '../assets/workspace/history.svg'
import memoryGlyph from '../assets/workspace/memory.svg'
import examGlyph from '../assets/workspace/exam.svg'
import knowledgeGlyph from '../assets/workspace/knowledge.svg'
import baziGlyph from '../assets/workspace/bazi.svg'
import competitionGlyph from '../assets/workspace/competition.svg'
import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { NativeButton } from '../ui/NativeButton'
import { workspaceRegistration, type WorkspaceModule } from './workspaceRegistry'
import { DEFAULT_ICON_PREFERENCES, getIconPreferencesSnapshot, iconStrokeWidth, subscribeIconPreferences, type IconPreferences } from './iconPreferences'

const WORKSPACE_ICON_SIZES = {
  compact: 15,
  navigation: 24,
  sidebar: 20,
  card: 24,
  preview: 18,
  page: 28,
  empty: 24,
  entry: 32,
} as const

const WORKSPACE_DESIGN_GLYPHS: Record<WorkspaceModule, string> = { generator: generatorGlyph, materials: materialsGlyph, history: historyGlyph, memory: memoryGlyph, exam: examGlyph, knowledge: knowledgeGlyph, bazi: baziGlyph, competition: competitionGlyph }

export type WorkspaceIconSize = keyof typeof WORKSPACE_ICON_SIZES

export type WorkspaceIconProps = {
  className?: string
  module: WorkspaceModule
  glyphs?: Partial<Record<WorkspaceModule, string>>
  preferences?: IconPreferences
  size?: WorkspaceIconSize
}

/** Keeps workspace symbols visually consistent while their semantic color comes from CSS tokens. */
export function WorkspaceIcon({ className = '', module, glyphs, preferences, size = 'navigation' }: WorkspaceIconProps) {
  // 全部身份图标共用稳定快照；设置预览只覆盖当前实例，不修改已应用的偏好。
  const saved = useSyncExternalStore(subscribeIconPreferences, getIconPreferencesSnapshot, () => DEFAULT_ICON_PREFERENCES)
  const effective = preferences ?? saved
  const symbol = effective.symbols[module] ?? module
  const Icon = workspaceRegistration(symbol).icon
  const classNames = ['workspace-identity-icon', `workspace-identity-${module}`, `workspace-identity-${size}`, className]
    .filter(Boolean)
    .join(' ')

  return (
    <span className={classNames} aria-hidden="true" data-workspace-icon={module} data-icon-symbol={symbol} data-icon-tone={effective.tone} data-icon-badge={effective.badge}
      style={preferences ? { '--user-icon-stroke': iconStrokeWidth(effective.weight) } as CSSProperties : undefined}>
      {/* 默认字形直接复用设计稿矢量；自定义字重继续由现有 Lucide 组件承载。 */}
      {effective.weight === 'regular' ? <svg className={`lucide workspace-design-glyph lucide-${Icon.displayName?.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase() ?? symbol}`} aria-hidden="true" strokeWidth={1.9} style={{ '--workspace-glyph': `url("${glyphs?.[symbol] ?? WORKSPACE_DESIGN_GLYPHS[symbol]}")`, width: WORKSPACE_ICON_SIZES[size], height: WORKSPACE_ICON_SIZES[size] } as CSSProperties} /> : <Icon size={WORKSPACE_ICON_SIZES[size]} strokeWidth={1.9} />}
    </span>
  )
}

export type WorkspacePageHeaderProps = {
  actions?: ReactNode
  className?: string
  description?: ReactNode
  eyebrow?: ReactNode
  heading?: ReactNode
  module: WorkspaceModule
  title: ReactNode
}

export function WorkspacePageHeader({
  actions,
  className = '',
  description,
  eyebrow,
  heading,
  module,
  title,
}: WorkspacePageHeaderProps) {
  const classNames = ['module-page-header', 'workspace-page-header', `workspace-page-header-${module}`, className]
    .filter(Boolean)
    .join(' ')

  return (
    <header className={classNames} data-workspace-page-title tabIndex={-1}>
      <div className="workspace-page-identity">
        <WorkspaceIcon module={module} size="page" />
        <div className="workspace-page-header-copy">
          {/* 缺省文案不留空节点，页头随实际内容收合。 */}
          {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
          {typeof title === 'string' || typeof title === 'number'
            ? <h1>{title}</h1>
            : <><h1>{heading ?? workspaceRegistration(module).label}</h1><div className="workspace-page-header-title">{title}</div></>}
          {description ? <small>{description}</small> : null}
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
  hidden?: boolean
  items: WorkspaceMetric[]
}

export function WorkspaceMetricStrip({ ariaLabel, className = '', hidden = false, items }: WorkspaceMetricStripProps) {
  const classNames = ['module-page-summary', 'workspace-metric-strip', className].filter(Boolean).join(' ')

  if (hidden || !items.length) return null

  return (
    <div className={classNames} role="group" aria-label={ariaLabel}>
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
  summary?: WorkspaceMetricStripProps
}

/** Couples the shared page identity and metrics so core workspaces keep the same hierarchy. */
/* 中文注释：诊断指标已收进各模块 Inspector（chrome 减负），summary 仅供设置内嵌面板等非工作区宿主使用。 */
export function WorkspacePageOverview({ summary, ...header }: WorkspacePageOverviewProps) {
  return (
    <>
      <WorkspacePageHeader {...header} />
      {summary ? <WorkspaceMetricStrip {...summary} /> : null}
    </>
  )
}

export function WorkspaceModuleLoading({ module }: { module: WorkspaceModule }) {
  return (
    <section className="workspace-module-loading" role="status" aria-live="polite">
      <WorkspaceIcon module={module} size="page" />
      <span>
        <strong>正在载入{workspaceRegistration(module).label}</strong>
        <small>正在准备页面结构与本地状态。</small>
      </span>
      <i aria-hidden="true"><b /><b /><b /></i>
    </section>
  )
}

/** Mirrors the real shell so first paint feels continuous instead of blocked by a generic overlay. */
export function AppInitialLoading({ errorMessage, onRetry }: { errorMessage?: string; onRetry?: () => void }) {
  return (
    <section className="app-initial-loading" role={errorMessage ? 'alert' : 'status'} aria-live="polite" aria-label={errorMessage ? '应用载入失败' : '正在载入应用'}>
      <aside aria-hidden="true"><i /><i /><i /><i /><i /></aside>
      <div>
        <header><span /><strong /></header>
        <section><i /><i /><i /><i /></section>
        <article><strong /><span /><span /><span /></article>
      </div>
      {errorMessage ? (
        <p className="app-initial-loading-error"><strong>载入未完成</strong><span>{errorMessage}</span>{onRetry ? <NativeButton type="button" onClick={onRetry}>重试</NativeButton> : null}</p>
      ) : <p>正在载入工作区与素材库…</p>}
    </section>
  )
}