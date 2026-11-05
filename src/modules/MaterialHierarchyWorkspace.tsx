import { ArrowLeft, FolderInput, MoreHorizontal, Plus } from 'lucide-react'
import { useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { categoryIdForNewGroup, materialGroupsForCategory, type MaterialCategoryFilter, type MaterialCategoryIndex } from '../materialLibraryCategories'
import { NativeButton, NativeEmptyState, NativeMenu, NativeTextField } from '../ui/native'
import { isMaterialGroupContainer, isMaterialGroupUsable, materialHierarchyModules } from '../../shared/materialHierarchy.mjs'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import { NativeContextMenu } from '../ui/NativeContextMenu'
import { ReorderHandle } from '../ui/ReorderHandle'
import { WorkspaceIcon, WorkspacePageOverview } from './workspaceIdentity'
import { MaterialLibraryCardActions, MaterialLibraryCardButton } from './MaterialLibraryCard'
import { MaterialLibraryCatalogScope, MaterialLibraryListHeading, MaterialLibraryRowMetadata, MaterialLibraryViewControls } from './MaterialLibraryViewControls'
import { orderMaterialGroups } from './materialGroupOrdering'
import { filterMaterialLibraryGroups, sortMaterialLibraryGroups, type MaterialLibraryViewPreference } from './materialLibraryView'
import type { MaterialGroupCreationOptions, MaterialNodeContentMode } from './materialHierarchyTypes'
import { useMaterialLibraryReorder, type MaterialLibraryReorderAction } from './useMaterialLibraryReorder'

type Props = {
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  categoryIndex: MaterialCategoryIndex
  initialCategoryFilter: MaterialCategoryFilter
  includeDescendants: boolean
  onToggleDescendants: () => void
  renderBrowser: (
    content: ReactNode,
    filter: MaterialCategoryFilter,
    onSelect: (filter: MaterialCategoryFilter) => void,
    libraryId: number | null,
    onOpenLibrary: (group: MaterialGroup) => void,
    libraryOrderDisabled: boolean,
  ) => ReactNode
  onCategoryChange: (filter: MaterialCategoryFilter) => void
  initialLibraryId?: number | null
  initialLibraryName?: string
  busy: boolean
  statusOk: boolean
  pageSize: number
  selectedGroupId: number | null
  pinnedGroupIds: number[]
  groupOrderIds: number[]
  viewPreference: MaterialLibraryViewPreference
  onViewPreferenceChange: (preference: MaterialLibraryViewPreference) => void
  onTogglePinGroup: (id: number) => unknown
  onReorderGroup: MaterialLibraryReorderAction
  onClose: () => void
  onCreateGroup: (name: string, categoryId: number | null, description?: string, options?: MaterialGroupCreationOptions) => Promise<boolean>
  onMoveGroup: (id: number, parentGroupId: number | null, categoryId?: number | null) => Promise<boolean>
  onOpenGroup: (id: number, event?: MouseEvent<HTMLButtonElement>) => void | Promise<void>
  onRenameGroup: (id: number, name: string, description?: string) => Promise<boolean>
  onDeleteGroup: (group: MaterialGroup) => void
  onCopyGroup?: (group: MaterialGroup) => unknown
  onArchiveGroup?: (group: MaterialGroup) => unknown
}

const categoryFilterField: CSSProperties = { display: 'grid', minWidth: 0, gap: 'var(--apple-space-1)', flex: '1 1 14rem' }
const boundedMenu: CSSProperties = { width: '100%', minWidth: 0 }

/** 素材库仅管理分类、父库、模块和素材；抽取配置与生成结果由生成模块管理。 */
export function MaterialHierarchyWorkspace({ groups, categories, categoryIndex, initialCategoryFilter, initialLibraryId, initialLibraryName, includeDescendants, onToggleDescendants, renderBrowser, onCategoryChange, busy, statusOk, pageSize, selectedGroupId, pinnedGroupIds, groupOrderIds, viewPreference, onViewPreferenceChange, onTogglePinGroup, onReorderGroup, onClose, onCreateGroup, onMoveGroup, onOpenGroup, onRenameGroup, onDeleteGroup, onCopyGroup, onArchiveGroup }: Props) {
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter)
  const filter = typeof categoryFilter === 'number' && !categories.some((category) => category.id === categoryFilter) ? 'all' : categoryFilter
  const categoryId = categoryIdForNewGroup(filter)
  const [mode, setMode] = useState<MaterialNodeContentMode>('all')
  const [libraryId, setLibraryId] = useState(() => groups.find((group) => isMaterialGroupContainer(group) && !group.archived
    && (initialLibraryId !== undefined ? group.id === initialLibraryId
      : initialLibraryName !== undefined && group.name === initialLibraryName && (group.categoryId ?? null) === categoryIdForNewGroup(initialCategoryFilter)))?.id ?? null)
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newMode, setNewMode] = useState<'direct' | 'modules'>('modules')
  const [movingId, setMovingId] = useState('')
  const [movingOpen, setMovingOpen] = useState(false)
  const [contextMenu, setContextMenu] = useState<{ group: MaterialGroup; x: number; y: number } | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [createdGroupKey, setCreatedGroupKey] = useState<{ name: string; parentId: number | null } | null>(null)
  const [browseContexts, setBrowseContexts] = useState(() => new Map<number | null, { search: string; visibleCount: number }>())
  const actionPending = useRef(false)
  const byId = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])
  const selectedLibrary = byId.get(libraryId ?? 0)
  const library = isMaterialGroupContainer(selectedLibrary) && isMaterialGroupUsable(selectedLibrary, byId) ? selectedLibrary : undefined
  const missingLibrary = libraryId !== null && !library
  const targetCategoryId = library ? library.categoryId ?? null : categoryId
  const createdGroup = createdGroupKey ? groups.find((group) => group.name === createdGroupKey.name
    && (group.parentGroupId ?? null) === createdGroupKey.parentId && (group.categoryId ?? null) === targetCategoryId) : undefined
  const libraries = useMemo(() => libraryId !== null ? materialHierarchyModules(groups, libraryId)
    : materialGroupsForCategory(groups, filter, categories, includeDescendants, categoryIndex)
      .filter((group) => group.parentGroupId == null && isMaterialGroupUsable(group)
        && (mode === 'all' || (group.contentMode ?? 'direct') === mode)),
  [groups, filter, categories, categoryIndex, includeDescendants, mode, libraryId])
  const pinned = useMemo(() => new Set(pinnedGroupIds), [pinnedGroupIds])
  const orderedLibraries = useMemo(() => sortMaterialLibraryGroups(orderMaterialGroups(libraries, pinnedGroupIds, groupOrderIds), viewPreference.sort, pinned), [libraries, pinnedGroupIds, groupOrderIds, viewPreference.sort, pinned])
  const filtered = useMemo(() => filterMaterialLibraryGroups(orderedLibraries, search), [orderedLibraries, search])
  const searching = Boolean(search.trim())
  const disabled = busy || pending || !statusOk
  const libraryOrderDisabled = disabled || editingId !== null || creating || movingOpen
  const visibleGroups = filtered.slice(0, visibleCount)
  const { nodes, rootRef, rowProps, handleProps } = useMaterialLibraryReorder({
    visibleGroups, pinnedIds: pinned, preference: viewPreference,
    disabled: libraryOrderDisabled, onReorder: onReorderGroup,
  })
  const movableGroups = groups.filter((group) => group.contentMode !== 'modules' && isMaterialGroupUsable(group, byId) && group.parentGroupId !== libraryId)
  const containers = groups.filter((group) => isMaterialGroupContainer(group) && isMaterialGroupUsable(group, byId))

  function resetEditing() {
    setCreating(false); setEditingId(null); setMovingId(''); setMovingOpen(false); setContextMenu(null); setError(''); setCreatedGroupKey(null)
  }

  function resetBrowse() {
    setVisibleCount(pageSize); resetEditing()
  }

  function changeSearch(value: string) {
    setSearch(value); setVisibleCount(pageSize)
  }

  function changeLibrary(nextId: number | null) {
    // 各层独立保留搜索与加载范围，返回时不混用其他父库的浏览条件。
    const context = browseContexts.get(nextId)
    setBrowseContexts((previous) => new Map(previous).set(libraryId, { search, visibleCount }))
    setLibraryId(nextId); setSearch(context?.search ?? ''); setVisibleCount(context?.visibleCount ?? pageSize); resetEditing()
  }

  function returnToLibraries() { changeLibrary(null) }

  function selectCategory(next: MaterialCategoryFilter) {
    if (disabled) return
    // 显式选择也同步到总览；返回当前分类时保留库列表的搜索与加载范围。
    onCategoryChange(next)
    if (libraryId !== null) returnToLibraries()
    if (next === filter) return
    setCategoryFilter(next)
    setSearch('')
    resetBrowse()
  }

  function startCreation() {
    setCreating(true); setNewName(''); setCreatedGroupKey(null)
  }

  function groupPath(group: MaterialGroup) {
    const parent = byId.get(group.parentGroupId ?? 0)
    return [categoryIndex.path(parent ? parent.categoryId : group.categoryId), parent?.name, group.name].filter(Boolean).join(' › ')
  }

  async function manage(action: () => unknown) {
    if (actionPending.current || disabled) return
    actionPending.current = true
    setPending(true); setError('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败，请重试') }
    finally { actionPending.current = false; setPending(false) }
  }

  function enter(group: MaterialGroup, event?: MouseEvent<HTMLButtonElement>) {
    if (disabled) return
    if (!isMaterialGroupContainer(group)) { void onOpenGroup(group.id, event); return }
    if (group.id !== libraryId) changeLibrary(group.id)
  }

  function moveGroup(id: number, parentGroupId: number | null) {
    void manage(async () => {
      if (await onMoveGroup(id, parentGroupId, parentGroupId === null ? targetCategoryId : undefined)) setMovingId('')
    })
  }

  function createGroup() {
    if (!newName.trim()) return
    void manage(async () => {
      if (await onCreateGroup(newName.trim(), targetCategoryId, undefined, {
        contentMode: library ? 'direct' : newMode, parentGroupId: library?.id ?? null, openAfterCreate: false,
      })) {
        // 新建结果不受此前的搜索遮挡；下一步入口不依赖列表是否已翻到该条。
        setCreatedGroupKey({ name: newName.trim(), parentId: library?.id ?? null })
        setNewName(''); setCreating(false); setSearch(''); setVisibleCount(pageSize)
        if (!library) setMode(newMode)
      }
    })
  }

  function saveName() {
    if (editingId === null || !editName.trim()) return
    const group = byId.get(editingId)
    if (group) void manage(async () => { if (await onRenameGroup(group.id, editName.trim(), group.description)) setEditingId(null) })
  }

  function showMenu(group: MaterialGroup, event: MouseEvent<HTMLButtonElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    setContextMenu({ group, x: bounds.left, y: bounds.bottom })
  }

  function menuAction(action: string) {
    const group = contextMenu?.group
    setContextMenu(null)
    if (!group) return
    if (action === 'open') enter(group)
    else if (action === 'rename') { setEditingId(group.id); setEditName(group.name) }
    else if (action === 'pin') void manage(() => onTogglePinGroup(group.id))
    else if (action === 'delete') onDeleteGroup(group)
    else if (action === 'copy') void manage(() => onCopyGroup?.(group))
    else if (action === 'archive') void manage(() => onArchiveGroup?.(group))
    else if (action.startsWith('move:')) moveGroup(group.id, action === 'move:root' ? null : Number(action.slice(5)))
  }

  function changeView(preference: MaterialLibraryViewPreference) {
    onViewPreferenceChange(preference)
    if (preference.sort !== viewPreference.sort) setVisibleCount(pageSize)
  }

  function nameEditor(group: MaterialGroup) {
    return <div className="material-library-card-main editing"><WorkspaceIcon module="materials" size="card" /><span className="material-library-card-copy">
      <NativeTextField className="native-inline-input" aria-label="编辑素材库名称" value={editName} onChange={(event) => setEditName(event.target.value)} disabled={disabled} autoFocus onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat) return
        if (event.key === 'Enter') saveName()
        if (event.key === 'Escape') setEditingId(null)
      }} />
      <small>{groupPath(group)}</small>
    </span></div>
  }

  // 与展示状态一样，编辑操作独立放在元数据之后，保持列表三列对齐。
  function nameEditorActions() {
    return <div className="material-library-card-actions"><NativeButton onClick={saveName} disabled={disabled || !editName.trim()}>保存</NativeButton><NativeButton onClick={() => setEditingId(null)} disabled={disabled}>取消</NativeButton></div>
  }

  const materialTotal = libraries.reduce((sum, group) => sum + (isMaterialGroupContainer(group) ? group.aggregateItemCount ?? 0 : group.itemCount), 0)
  const overview = <WorkspacePageOverview module="materials" eyebrow="内容资产" title={library?.name ?? '素材库'} description={`${libraries.length} 个素材库 · ${materialTotal} 条素材`} actions={<div className="material-library-header-actions">
      <NativeButton className="native-action-button" onClick={() => { if (libraryId === null) onClose(); else returnToLibraries() }} disabled={disabled}><ArrowLeft size={16} />{libraryId === null ? '返回素材库' : '返回库列表'}</NativeButton>
      {library ? <><NativeButton className="native-action-button" style={{ paddingInline: 'var(--apple-space-2)' }} onClick={(event) => showMenu(library, event)} disabled={disabled}><MoreHorizontal size={16} />管理当前素材库</NativeButton><NativeButton className="native-action-button" aria-expanded={movingOpen} onClick={() => setMovingOpen(!movingOpen)} disabled={disabled}><FolderInput size={16} />迁入素材库</NativeButton></> : null}
      <NativeButton className="native-action-button primary material-library-create-toggle" onClick={() => { if (creating) setCreating(false); else startCreation() }} disabled={disabled}><Plus size={16} />{creating ? '取消新建' : '新建素材库'}</NativeButton>
    </div>} />
  const catalog = <div className="material-library-catalog" aria-busy={pending}>
    {missingLibrary ? <NativeEmptyState title="素材库已移出或不可用" description="返回库列表重新选择。" action={<NativeButton onClick={returnToLibraries}>返回库列表</NativeButton>} /> : <>
      <MaterialLibraryCatalogScope label={library ? '当前位置' : '当前分类'} path={library ? groupPath(library) : filter === 'all' ? '全部素材库' : categoryIndex.path(categoryId)}>
        {!library && typeof filter === 'number' ? <NativeButton className={includeDescendants ? 'native-action-button active' : 'native-action-button'} type="button" aria-pressed={includeDescendants} disabled={disabled} onClick={() => { onToggleDescendants(); resetBrowse() }}>
          {includeDescendants ? '包含子分类' : '仅当前分类'}
        </NativeButton> : null}
      </MaterialLibraryCatalogScope>
      {!library ? <div className="material-library-view-toolbar" role="group" aria-label="筛选素材库">
        <label style={categoryFilterField}><small className="material-library-sort-note">内容类型</small><NativeMenu aria-label="素材库管理形式" style={boundedMenu} value={mode} disabled={disabled} onChange={(event) => { setMode(event.target.value as MaterialNodeContentMode); resetBrowse() }}><option value="all">全部形式</option><option value="modules">包含素材库</option><option value="direct">直接存放素材</option></NativeMenu></label>
      </div> : null}
      <MaterialLibraryViewControls key={libraryId ?? 'libraries'} preference={viewPreference} onChange={changeView} search={{ value: search, onChange: changeSearch, resultCount: filtered.length, disabled: pending }} />
      {library && movingOpen ? <div className="material-library-batch-bar" role="group" aria-label="迁入素材库">
        <div style={categoryFilterField}><NativeMenu aria-label="选择迁入的已有素材库" style={boundedMenu} value={movingId} onChange={(event) => setMovingId(event.target.value)} disabled={disabled}><option value="">选择要迁入的素材库</option>{movableGroups.map((group) => <option value={group.id} key={group.id}>{groupPath(group)}</option>)}</NativeMenu></div>
        <NativeButton onClick={() => moveGroup(Number(movingId), library.id)} disabled={disabled || !movingId}>确认迁入</NativeButton><NativeButton onClick={() => setMovingOpen(false)} disabled={disabled}>取消</NativeButton>
      </div> : null}
      {creating ? <div className="dialog-form-fields" role="group" aria-label="新建素材库"><div className="material-library-view-toolbar">
        <NativeTextField aria-label="新素材库名称" placeholder="名称" value={newName} maxLength={80} onChange={(event) => setNewName(event.target.value)} disabled={disabled} autoFocus onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !event.repeat) createGroup() }} />
        {!library ? <NativeMenu aria-label="新建素材库形式" value={newMode} onChange={(event) => setNewMode(event.target.value as 'direct' | 'modules')} disabled={disabled}><option value="modules">包含素材库</option><option value="direct">直接存放素材</option></NativeMenu> : null}
        <NativeButton variant="primary" onClick={createGroup} disabled={disabled || !newName.trim()}>创建</NativeButton>
      </div><p className="helper-text">{library || newMode === 'direct' ? '创建后进入素材库，录入或导入素材。' : '创建后可在其中新建或迁入素材库，再整理素材。'}</p></div> : null}
      {createdGroup ? <div className="material-library-view-toolbar" role="status"><span>已创建「{createdGroup.name}」</span><NativeButton onClick={(event) => enter(createdGroup, event)} disabled={disabled}>{isMaterialGroupContainer(createdGroup) ? '进入管理素材库' : '进入录入素材'}</NativeButton></div> : null}
      {library && editingId === library.id ? <div className="material-library-card">{nameEditor(library)}{nameEditorActions()}</div> : null}
      {error ? <p className="helper-text" role="alert">{error}</p> : null}
      <div className="material-library-grid" data-view={viewPreference.view} role="group" aria-label="素材库列表" ref={rootRef}>
        {viewPreference.view === 'list' && filtered.length ? <MaterialLibraryListHeading preference={viewPreference} onChange={changeView} /> : null}
        {visibleGroups.map((group, index) => <article className={group.id === selectedGroupId ? 'material-library-card active' : 'material-library-card'} data-material-group-id={group.id} data-hierarchy-node-id={group.id} data-pinned={pinned.has(group.id) || undefined} {...rowProps(nodes[index])} key={group.id} onContextMenu={(event) => { event.preventDefault(); setContextMenu({ group, x: event.clientX, y: event.clientY }) }} onKeyDown={(event) => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
          event.preventDefault(); const bounds = event.currentTarget.getBoundingClientRect(); setContextMenu({ group, x: bounds.left, y: bounds.bottom })
        }}>
          {editingId === group.id ? nameEditor(group) : <MaterialLibraryCardButton group={group} locationLabel={library ? `${categoryIndex.path(group.categoryId)} › ${library.name}` : categoryIndex.path(group.categoryId)} active={group.id === selectedGroupId} aria-label={`打开素材库 ${group.name}`} data-reorder-surface onClick={(event) => enter(group, event)} disabled={disabled} />}
          {viewPreference.view === 'list' ? <MaterialLibraryRowMetadata group={group} /> : null}
          {editingId === group.id ? nameEditorActions() : <MaterialLibraryCardActions group={group} pinned={pinned.has(group.id)} disabled={disabled} onTogglePin={onTogglePinGroup} onOpenMenu={(event) => showMenu(group, event)}>
            {viewPreference.sort === 'manual' ? <ReorderHandle label={`素材库 ${group.name}`} {...handleProps(nodes[index])} /> : null}
          </MaterialLibraryCardActions>}
        </article>)}
        {!filtered.length ? <NativeEmptyState style={{ gridColumn: '1 / -1' }} icon={<WorkspaceIcon module="materials" size="empty" />} title={searching ? '没有匹配的素材库' : '当前没有素材库'} description={searching ? '试试其他名称或说明，或清除搜索查看完整列表。' : library ? '可新建素材库后录入素材，也可迁入已有素材库。' : '可在当前分类新建素材库，或切换分类与内容类型。'} action={!searching ? <NativeButton onClick={startCreation} disabled={disabled}>{library ? '新建第一个素材库' : '在当前分类新建素材库'}</NativeButton> : undefined} /> : null}
      </div>
      {filtered.length > visibleCount ? <NativeButton className="load-more-button material-library-load-more" onClick={() => setVisibleCount((count) => count + pageSize)}>继续显示 {Math.min(pageSize, filtered.length - visibleCount)} 个素材库</NativeButton> : null}
    </>}
  </div>

  return <>
    {overview}
    {renderBrowser(catalog, library ? library.categoryId ?? 'unclassified' : filter, selectCategory, library?.id ?? null, enter, libraryOrderDisabled)}
    <NativeContextMenu label={contextMenu ? `${contextMenu.group.name} 操作` : '素材库操作'} open={contextMenu !== null} x={contextMenu?.x ?? 0} y={contextMenu?.y ?? 0} onClose={() => setContextMenu(null)}>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('open')}>打开素材库</NativeButton>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('rename')}>重命名</NativeButton>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('pin')}>{contextMenu && pinned.has(contextMenu.group.id) ? '取消置顶' : '置顶素材库'}</NativeButton>
      {onCopyGroup ? <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('copy')}>复制素材库</NativeButton> : null}
      {onArchiveGroup ? <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('archive')}>归档素材库</NativeButton> : null}
      {contextMenu?.group.contentMode !== 'modules' && containers.some((group) => group.id !== contextMenu?.group.parentGroupId) ? <NativeMenu role="menuitem" aria-label="移动素材库至" value="" disabled={disabled} onChange={(event) => menuAction(`move:${event.target.value}`)}><option value="">移动至素材库…</option>{containers.filter((group) => group.id !== contextMenu?.group.parentGroupId).map((group) => <option value={group.id} key={group.id}>{groupPath(group)}</option>)}</NativeMenu> : null}
      {contextMenu?.group.parentGroupId != null ? <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('move:root')}>移出为普通素材库</NativeButton> : null}
      <NativeButton variant="danger" role="menuitem" disabled={disabled} onClick={() => menuAction('delete')}>删除素材库</NativeButton>
    </NativeContextMenu>
  </>
}