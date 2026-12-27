import { materialLibraryCountLabel } from './materialLibraryModes'
import { MoreHorizontal, Pin } from 'lucide-react'
import type { ComponentProps, MouseEvent, ReactNode } from 'react'
import { NativeButton } from '../ui/native'
import { nativeClassNames } from '../ui/nativeClassNames'
import type { MaterialGroup } from './appSupport'
import { WorkspaceIcon } from './workspaceIdentity'

export type MaterialLibraryCardCopyProps = {
  group: MaterialGroup
  active?: boolean
  /** 提供位置时展示管理卡片详情，抽取结果只展示库名。 */
  locationLabel?: string
  /** 跨分类选择时在触屏上也能直接辨别同名素材库。 */
  showLocation?: boolean
  /** 显式摘要替代数量、路径和说明；null 用于隐藏元信息。 */
  summary?: ReactNode
  nameSuffix?: ReactNode
}

/** 分类目录与父库内的素材库共用名称、数量和来源路径展示。 */
export function MaterialLibraryCardCopy({ group, active = false, locationLabel, showLocation, summary, nameSuffix }: MaterialLibraryCardCopyProps) {
  const counts = locationLabel === undefined ? null : materialLibraryCountLabel(group)
  return (
    <span className="material-library-card-copy">
      <span className="material-library-card-title-line">
        <strong style={counts === null ? { whiteSpace: 'normal', overflowWrap: 'anywhere' } : undefined}>{group.name}{nameSuffix}</strong>
        {active ? <em>当前</em> : null}
      </span>
      {summary != null ? <small>{summary}</small> : null}
      {summary === undefined && counts !== null ? <>
        <small title={`${counts} · ${locationLabel}`}>{materialLibraryCountLabel(group, true)}{showLocation && locationLabel ? ` · ${locationLabel}` : null}</small>
        {group.description ? <small className="material-library-description" title={group.description}>{group.description}</small> : null}
      </> : null}
    </span>
  )
}

export type MaterialLibraryCardButtonProps = Omit<ComponentProps<typeof NativeButton>, 'children'> & MaterialLibraryCardCopyProps & {
  header?: ReactNode
  trailing?: ReactNode
}

export function MaterialLibraryCardButton({ group, active = false, locationLabel, showLocation, summary, header, nameSuffix, trailing, className, ...props }: MaterialLibraryCardButtonProps) {
  return (
    <NativeButton {...props} className={nativeClassNames('material-library-card-main', className)} aria-current={props['aria-current'] ?? (active ? 'page' : undefined)}>
      {header}
      <WorkspaceIcon module="materials" size="card" />
      <MaterialLibraryCardCopy group={group} active={active} locationLabel={locationLabel} showLocation={showLocation} summary={summary} nameSuffix={nameSuffix} />
      {trailing}
    </NativeButton>
  )
}

export type MaterialLibraryCardActionsProps = {
  group: MaterialGroup
  pinned: boolean
  disabled: boolean
  onTogglePin?: (groupId: number) => unknown
  onOpenMenu?: (event: MouseEvent<HTMLButtonElement>) => unknown
  children?: ReactNode
}

export function MaterialLibraryCardActions({ group, pinned, disabled, onTogglePin, onOpenMenu, children }: MaterialLibraryCardActionsProps) {
  return (
    <div className="material-library-card-actions">
      {children}
      {onTogglePin ? <NativeButton className={pinned ? 'native-icon-action compact quiet active' : 'native-icon-action compact quiet'} type="button" aria-label={`${pinned ? '取消置顶' : '置顶'}素材库 ${group.name}`} aria-pressed={pinned} title={pinned ? '取消置顶素材库' : '置顶素材库'} onClick={() => onTogglePin(group.id)} disabled={disabled}>
        <Pin size={14} aria-hidden="true" />
      </NativeButton> : null}
      {onOpenMenu ? <NativeButton className="native-icon-action compact quiet" type="button" aria-label={`管理素材库 ${group.name}`} title="素材库操作" aria-haspopup="menu" onClick={onOpenMenu} disabled={disabled}>
        <MoreHorizontal size={14} aria-hidden="true" />
      </NativeButton> : null}
    </div>
  )
}