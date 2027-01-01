import '../styles/apple-material-library-view.css'
import { ArrowLeft, Plus } from 'lucide-react'
import { NativeContextMenu } from '../ui/NativeContextMenu'
import type { MaterialGroup } from './appSupport'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { canContainMaterialGroups, createMaterialGroupIndex } from '../../shared/materialHierarchy.mjs'
import { NativeButton, NativeMenu } from '../ui/native'
import type { MaterialLibraryWorkspaceProps } from './materialLibraryWorkspace'
import { MaterialLibraryCardActions, MaterialLibraryCardButton } from './MaterialLibraryCard'
import { MaterialLibraryCreateDialog } from './MaterialLibraryCreateDialog'
import { MaterialLibraryModeDialog } from './MaterialLibraryModeDialog'
import { MaterialLibraryModeField } from './MaterialLibraryModeField'
import { materialLibraryCountLabel, newMaterialLibraryMode, type MaterialLibraryMode } from './materialLibraryModes'
import { orderMaterialGroups } from './materialGroupOrdering'

export type MaterialLibraryChildrenBrowseCache = Map<number, { visibleCount: number; scrollTop: number }>

/** 混合库直接组合子库和本库素材，子库只加载目录数据，素材仍由现有分页列表管理。 */
export function MaterialLibraryChildren({ groupId, workspace, browseCache, onReturnToParent, onCloseContent }: { groupId: number; workspace: MaterialLibraryWorkspaceProps; browseCache: MaterialLibraryChildrenBrowseCache; onReturnToParent: (id: number) => void; onCloseContent: () => void }) {
  const hierarchy = useMemo(() => createMaterialGroupIndex(workspace.groups), [workspace.groups])
  const group = hierarchy.byId.get(groupId)
  const createdContainerId = useRef<number | null>(null)
  const onOpenGroup = workspace.onOpenGroup
  useEffect(() => {
    const id = createdContainerId.current
    if (id === null || !hierarchy.isUsable(id)) return
    // 等创建回执进入目录后再导航，避免旧目录把新容器误当成可写素材库。
    createdContainerId.current = null
    void onOpenGroup(id)
  }, [hierarchy, onOpenGroup])
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [mode, setMode] = useState<MaterialLibraryMode>(() => newMaterialLibraryMode())
  const [modeGroup, setModeGroup] = useState<MaterialGroup | null>(null)
  const [editing, setEditing] = useState<MaterialGroup | null>(null)
  const [editName, setEditName] = useState('')
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null)
  const [visibleCount, setVisibleCount] = useState(() => browseCache.get(groupId)?.visibleCount ?? workspace.pageSize)
  const gridRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // 返回父库恢复其续显范围与子网格位置，新库仍从首批、顶部开始。
    if (gridRef.current) gridRef.current.scrollTop = browseCache.get(groupId)?.scrollTop ?? 0
  }, [browseCache, groupId])
  function rememberBrowse(count = visibleCount) {
    browseCache.set(groupId, { visibleCount: count, scrollTop: gridRef.current?.scrollTop ?? 0 })
  }
  const children = useMemo(() => orderMaterialGroups(hierarchy.childrenOf(groupId, true), workspace.pinnedGroupIds, workspace.groupOrderIds), [hierarchy, groupId, workspace.pinnedGroupIds, workspace.groupOrderIds])
  if (!group || !hierarchy.isUsable(groupId)) return null
  const disabled = workspace.busy || !workspace.statusOk
  const menuGroup = menu ? hierarchy.byId.get(menu.id) : undefined
  const containsChildren = canContainMaterialGroups(group)
  const path = hierarchy.pathIds(groupId).map((id) => hierarchy.byId.get(id)?.name).filter(Boolean).join(' › ')
  const showContextCopy = group.parentGroupId != null || containsChildren
  return <section className="material-library-children" style={showContextCopy ? undefined : { padding: 0, marginInlineStart: 'auto', flexShrink: 0 }} aria-label="子素材库">
    <header className="material-library-view-toolbar">
      {showContextCopy ? <div className="material-library-card-copy" style={{ flex: '1 1 14rem' }}>
        <strong title={path}>{group.parentGroupId == null && containsChildren ? '子素材库' : path}</strong>
        <small title={materialLibraryCountLabel(group)}>{materialLibraryCountLabel(group, true)}</small>
      </div> : null}
      <div className="material-library-view-toolbar" style={{ maxWidth: '100%', marginInlineStart: showContextCopy ? undefined : 'auto' }}>
        {group.parentGroupId != null ? <NativeButton className="native-action-button" leadingIcon={<ArrowLeft size={16} aria-hidden="true" />} disabled={disabled} onClick={() => onReturnToParent(group.parentGroupId!)}>返回父库</NativeButton> : null}
        <NativeButton className="native-action-button" disabled={disabled} onClick={() => setModeGroup(group)}>{containsChildren ? '素材库形式' : '启用子库'}</NativeButton>
        {containsChildren ? <NativeButton className="native-action-button primary" leadingIcon={<Plus size={16} aria-hidden="true" />} disabled={disabled} onClick={() => { setMode(newMaterialLibraryMode()); setName(''); setCreating(true) }}>新建子素材库</NativeButton> : null}
      </div>
    </header>
    {containsChildren ? <>
      {children.length ? <div className="material-library-grid" role="group" aria-label="本库的子素材库" ref={gridRef} onScroll={() => rememberBrowse()}>
        {children.slice(0, visibleCount).map((child) => <article className="material-library-card" key={child.id}>
          <MaterialLibraryCardButton group={child} locationLabel={path} aria-label={`打开素材库 ${child.name}`} disabled={disabled} onClick={(event) => void workspace.onOpenGroup(child.id, event)} />
          <MaterialLibraryCardActions group={child} disabled={disabled} pinned={workspace.pinnedGroupIds.includes(child.id)} onTogglePin={workspace.onTogglePinGroup} onOpenMenu={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect()
            setMenu({ id: child.id, x: bounds.left, y: bounds.bottom })
          }} />
        </article>)}
      </div> : <div className="helper-text">暂无子素材库，可直接添加本库素材，或新建子素材库继续整理。</div>}
      {visibleCount < children.length ? <NativeButton className="native-action-button" onClick={() => { const count = visibleCount + workspace.pageSize; rememberBrowse(count); setVisibleCount(count) }}>继续显示子素材库</NativeButton> : null}
      <strong>本库素材</strong>
    </> : null}
    {creating ? <MaterialLibraryCreateDialog name={name} onNameChange={setName} busy={disabled} description={`保存到：${path}`} onClose={() => setCreating(false)} onCreate={(value) => workspace.onCreateGroup(value, hierarchy.categoryIdOf(groupId) ?? null, '', { contentMode: mode, parentGroupId: groupId, onCreated: (created) => { if (created.contentMode === 'modules') createdContainerId.current = created.id } })} submitLabel="创建并打开" beforeName={(locked) => <MaterialLibraryModeField value={mode} onChange={setMode} disabled={locked} remember />} /> : null}
    {modeGroup ? <MaterialLibraryModeDialog group={modeGroup} initialMode={canContainMaterialGroups(modeGroup) ? undefined : 'mixed'} disabled={disabled} onChange={async (id, nextMode, expectedMode, requestId) => {
      const saved = await workspace.onChangeGroupMode(id, nextMode, expectedMode, requestId)
      if (saved && id === groupId && nextMode === 'modules') onCloseContent()
      return saved
    }} onClose={() => setModeGroup(null)} /> : null}
    {editing ? <MaterialLibraryCreateDialog title="重命名素材库" name={editName} onNameChange={setEditName} busy={disabled} onClose={() => setEditing(null)} onCreate={(value) => workspace.onRenameGroup(editing.id, value, editing.description)} submitLabel="保存" /> : null}
    <NativeContextMenu label={menuGroup ? `${menuGroup.name} 操作` : '素材库操作'} open={Boolean(menuGroup)} x={menu?.x ?? 0} y={menu?.y ?? 0} onClose={() => setMenu(null)}>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => { if (menuGroup) void workspace.onOpenGroup(menuGroup.id); setMenu(null) }}>打开素材库</NativeButton>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => { if (menuGroup) { setEditing(menuGroup); setEditName(menuGroup.name) } setMenu(null) }}>重命名</NativeButton>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => { setModeGroup(menuGroup ?? null); setMenu(null) }}>素材库形式</NativeButton>
      {workspace.onCopyGroup ? <NativeButton role="menuitem" disabled={disabled} onClick={() => { if (menuGroup) void workspace.onCopyGroup?.(menuGroup); setMenu(null) }}>复制素材库</NativeButton> : null}
      {workspace.onArchiveGroup ? <NativeButton role="menuitem" disabled={disabled} onClick={() => { if (menuGroup) void workspace.onArchiveGroup?.(menuGroup); setMenu(null) }}>归档素材库</NativeButton> : null}
      {menuGroup ? <NativeMenu role="menuitem" aria-label="移动素材库至" value="" disabled={disabled} onChange={(event) => { void workspace.onMoveGroup(menuGroup.id, event.target.value === 'root' ? null : Number(event.target.value), hierarchy.categoryIdOf(menuGroup.id)); setMenu(null) }}>
        <option value="">移动至素材库…</option><option value="root">移出到所属目录</option>
        {workspace.groups.filter((target) => target.id !== menuGroup.parentGroupId && hierarchy.canAttach(menuGroup.id, target.id)).map((target) => <option value={target.id} key={target.id}>{hierarchy.pathIds(target.id).map((id) => hierarchy.byId.get(id)?.name).join(' › ')}</option>)}
      </NativeMenu> : null}
      <NativeButton role="menuitem" variant="danger" disabled={disabled} onClick={() => { if (menuGroup) workspace.onDeleteGroup(menuGroup); setMenu(null) }}>删除素材库</NativeButton>
    </NativeContextMenu>
  </section>
}