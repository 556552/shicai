import { MaterialLibraryModeDialog } from './MaterialLibraryModeDialog'
import { newMaterialLibraryMode, type MaterialLibraryModeChange } from './materialLibraryModes'
import { ArrowLeft, FolderInput, MoreHorizontal, Plus } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { categoryIdForNewGroup, materialGroupsForCategory, type MaterialCategoryFilter, type MaterialCategoryIndex } from '../materialLibraryCategories'
import { NativeButton, NativeEmptyState, NativeMenu, NativeTextField } from '../ui/native'
import { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, isMaterialGroupContainer } from '../../shared/materialHierarchy.mjs'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import { NativeContextMenu } from '../ui/NativeContextMenu'
import { ReorderHandle } from '../ui/ReorderHandle'
import { WorkspaceIcon, WorkspacePageOverview } from './workspaceIdentity'
import { MaterialLibraryCardActions, MaterialLibraryCardButton } from './MaterialLibraryCard'
import { MaterialLibraryCatalogScope, MaterialLibraryListHeading, MaterialLibraryRowMetadata, MaterialLibraryViewControls } from './MaterialLibraryViewControls'
import { orderMaterialGroups } from './materialGroupOrdering'
import { filterMaterialLibraryGroups, sortMaterialLibraryGroups, type MaterialLibraryViewPreference } from './materialLibraryView'
import type { MaterialGroupCreationOptions, MaterialNodeContentMode } from './materialHierarchyTypes'
import { readMaterialLibraryScroll, restoreMaterialLibraryScroll, type MaterialLibraryScrollPosition } from './materialLibraryNavigationScroll'
import { useMaterialLibraryReorder, type MaterialLibraryReorderAction } from './useMaterialLibraryReorder'
import { useStableEvent } from './useAppEnvironment'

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
  onCurrentLibraryChange?: (id: number | null) => void
  initialBrowseScroll?: MaterialLibraryScrollPosition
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
  onRequestCreateGroup: (categoryId: number | null, options: MaterialGroupCreationOptions) => void
  onChangeGroupMode: MaterialLibraryModeChange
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
export function MaterialHierarchyWorkspace({ groups, categories, categoryIndex, initialCategoryFilter, initialLibraryId, onCurrentLibraryChange, initialBrowseScroll, includeDescendants, onToggleDescendants, renderBrowser, onCategoryChange, busy, statusOk, pageSize, selectedGroupId, pinnedGroupIds, groupOrderIds, viewPreference, onViewPreferenceChange, onTogglePinGroup, onReorderGroup, onClose, onRequestCreateGroup, onMoveGroup, onChangeGroupMode, onOpenGroup, onRenameGroup, onDeleteGroup, onCopyGroup, onArchiveGroup }: Props) {
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter)
  const filter = typeof categoryFilter === 'number' && !categories.some((category) => category.id === categoryFilter) ? 'all' : categoryFilter
  const categoryId = categoryIdForNewGroup(filter)
  const [mode, setMode] = useState<MaterialNodeContentMode>('all')
  const [libraryId, setLibraryId] = useState(() => groups.find((group) => isMaterialGroupContainer(group) && !group.archived
    && group.id === initialLibraryId)?.id ?? null)
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [movingId, setMovingId] = useState('')
  const [movingOpen, setMovingOpen] = useState(false)
  const [modeGroup, setModeGroup] = useState<MaterialGroup | null>(null)
  const [contextMenu, setContextMenu] = useState<{ group: MaterialGroup; x: number; y: number } | null>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [browseContexts, setBrowseContexts] = useState(() => new Map<number | null, { search: string; visibleCount: number; scroll: MaterialLibraryScrollPosition }>([[null, { search: '', visibleCount: pageSize, scroll: initialBrowseScroll ?? { page: 0, list: 0 } }]]))
  const pendingScroll = useRef<MaterialLibraryScrollPosition | null>(null)
  const actionPending = useRef(false)
  const hierarchy = useMemo(() => createMaterialGroupIndex(groups), [groups])
  const byId = hierarchy.byId
  const selectedLibrary = byId.get(libraryId ?? 0)
  const library = isMaterialGroupContainer(selectedLibrary) && Boolean(selectedLibrary && hierarchy.isUsable(selectedLibrary.id)) ? selectedLibrary : undefined
  const currentLibraryId = library?.id ?? null
  useLayoutEffect(() => {
    // 只发布实际挂载且可用的当前位置，切页或隐藏后不能让内容弹窗误返回旧库。
    onCurrentLibraryChange?.(currentLibraryId)
    return () => onCurrentLibraryChange?.(null)
  }, [currentLibraryId, onCurrentLibraryChange])
  const missingLibrary = libraryId !== null && !library
  const targetCategoryId = library ? hierarchy.categoryIdOf(library.id) ?? null : categoryId
  const libraries = useMemo(() => libraryId !== null ? hierarchy.childrenOf(libraryId, true)
    : materialGroupsForCategory(groups, filter, categories, includeDescendants, categoryIndex)
      .filter((group) => group.parentGroupId == null && hierarchy.isUsable(group.id)
        && (mode === 'all' || (group.contentMode ?? 'direct') === mode)),
  [groups, filter, categories, categoryIndex, includeDescendants, mode, libraryId, hierarchy])
  const pinned = useMemo(() => new Set(pinnedGroupIds), [pinnedGroupIds])
  const orderedLibraries = useMemo(() => sortMaterialLibraryGroups(orderMaterialGroups(libraries, pinnedGroupIds, groupOrderIds), viewPreference.sort, pinned), [libraries, pinnedGroupIds, groupOrderIds, viewPreference.sort, pinned])
  const filtered = useMemo(() => filterMaterialLibraryGroups(orderedLibraries, search), [orderedLibraries, search])
  const searching = Boolean(search.trim())
  const disabled = busy || pending || !statusOk
  const libraryOrderDisabled = disabled || editingId !== null || movingOpen
  const visibleGroups = filtered.slice(0, visibleCount)
  const { nodes, rootRef, rowProps, handleProps } = useMaterialLibraryReorder({
    visibleGroups, pinnedIds: pinned, preference: viewPreference,
    disabled: libraryOrderDisabled, onReorder: onReorderGroup,
  })
  useLayoutEffect(() => {
    if (!pendingScroll.current) return
    restoreMaterialLibraryScroll(rootRef.current?.closest<HTMLElement>('.material-library-page') ?? null, pendingScroll.current)
    pendingScroll.current = null
  }, [libraryId, filter, rootRef])
  const movableGroups = groups.filter((group) => hierarchy.canAttach(group.id, libraryId) && group.parentGroupId !== libraryId)
  const containers = groups.filter((group) => canContainMaterialGroups(group) && hierarchy.isUsable(group.id))

  function resetEditing() {
    setEditingId(null); setMovingId(''); setMovingOpen(false); setContextMenu(null); setError('')
  }

  function resetBrowse() {
    setVisibleCount(pageSize); resetEditing()
  }

  function changeSearch(value: string) {
    setSearch(value); setVisibleCount(pageSize)
  }

  function changeLibrary(nextId: number | null) {
    // 各层独立保留搜索、加载范围与阅读位置，返回时不混用其他父库的浏览条件。
    const context = browseContexts.get(nextId)
    const scroll = readMaterialLibraryScroll(rootRef.current?.closest<HTMLElement>('.material-library-page') ?? null)
    setBrowseContexts((previous) => new Map(previous).set(libraryId, { search, visibleCount, scroll }))
    pendingScroll.current = context?.scroll ?? { page: 0, list: 0 }
    setLibraryId(nextId); setSearch(context?.search ?? ''); setVisibleCount(context?.visibleCount ?? pageSize); resetEditing()
  }

  function returnToLibraries() {
    // 父库可能在创建或同步期间迁移分类；返回时确保它仍在当前列表范围内。
    const outsideScope = library && !materialGroupsForCategory([library], filter, categories, includeDescendants, categoryIndex).length
    changeLibrary(library?.parentGroupId ?? null)
    if (outsideScope && library?.parentGroupId == null) {
      pendingScroll.current = { page: 0, list: 0 }
      const next = library.categoryId ?? 'unclassified'
      setCategoryFilter(next); onCategoryChange(next); setSearch(''); setVisibleCount(pageSize)
    }
  }

  const selectCategory = useStableEvent((next: MaterialCategoryFilter) => {
    if (disabled) return
    // 显式选择也同步到总览；返回当前分类时保留库列表的搜索与加载范围。
    onCategoryChange(next)
    if (libraryId !== null) changeLibrary(null)
    if (next === filter) return
    pendingScroll.current = { page: 0, list: 0 }
    setCategoryFilter(next)
    setSearch('')
    resetBrowse()
  })

  function startCreation() {
    if (disabled || missingLibrary) return
    // 各层级复用同一创建弹窗，内容能力不由深度决定。
    onRequestCreateGroup(targetCategoryId, { contentMode: newMaterialLibraryMode(), parentGroupId: library?.id ?? null })
  }

  function groupPath(group: MaterialGroup) {
    return [categoryIndex.path(hierarchy.categoryIdOf(group.id)), ...hierarchy.pathIds(group.id).map((id) => byId.get(id)?.name)].filter(Boolean).join(' › ')
  }

  async function manage(action: () => unknown) {
    if (actionPending.current || disabled) return
    actionPending.current = true
    setPending(true); setError('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败，请重试') }
    finally { actionPending.current = false; setPending(false) }
  }

  const enter = useStableEvent((group: MaterialGroup, event?: MouseEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (canStoreMaterialItems(group)) { void onOpenGroup(group.id, event); return }
    if (group.id !== libraryId) changeLibrary(group.id)
  })

  function moveGroup(id: number, parentGroupId: number | null) {
    void manage(async () => {
      if (await onMoveGroup(id, parentGroupId, parentGroupId === null ? targetCategoryId : undefined)) setMovingId('')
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
    else if (action === 'mode') setModeGroup(group)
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
  const overview = <WorkspacePageOverview module="materials" eyebrow="内容资产" title={library?.name ?? '素材库'} description={`${library && canStoreMaterialItems(library) ? `本库 ${library.itemCount} 条素材 · ` : ''}${libraries.length} 个子素材库 · 子库共 ${materialTotal} 条素材`} actions={<div className="material-library-header-actions">
      <NativeButton className="native-action-button" onClick={() => { if (libraryId === null) onClose(); else returnToLibraries() }} disabled={disabled}><ArrowLeft size={16} />{libraryId === null ? '返回素材库' : '返回库列表'}</NativeButton>
      {library ? <>{canStoreMaterialItems(library) ? <NativeButton className="native-action-button" disabled={disabled} onClick={() => void onOpenGroup(library.id)}>查看本库素材与子库</NativeButton> : null}<NativeButton className="native-action-button" style={{ paddingInline: 'var(--apple-space-2)' }} onClick={(event) => showMenu(library, event)} disabled={disabled}><MoreHorizontal size={16} />管理当前素材库</NativeButton><NativeButton className="native-action-button" aria-expanded={movingOpen} onClick={() => setMovingOpen(!movingOpen)} disabled={disabled}><FolderInput size={16} />迁入素材库</NativeButton></> : null}
      {!missingLibrary ? <NativeButton className="native-action-button primary material-library-create-toggle" onClick={startCreation} aria-haspopup="dialog" disabled={disabled}><Plus size={16} />新建素材库</NativeButton> : null}
    </div>} />
  const catalog = <div className="material-library-catalog" aria-busy={pending}>
    {missingLibrary ? <NativeEmptyState title="素材库已移出或不可用" description="返回库列表重新选择。" /> : <>
      <MaterialLibraryCatalogScope label={library ? '当前位置' : '当前分类'} path={library ? groupPath(library) : filter === 'all' ? '全部素材库' : categoryIndex.path(categoryId)}>
        {!library && typeof filter === 'number' ? <NativeButton className={includeDescendants ? 'native-action-button active' : 'native-action-button'} type="button" aria-pressed={includeDescendants} disabled={disabled} onClick={() => { onToggleDescendants(); resetBrowse() }}>
          {includeDescendants ? '包含子分类' : '仅当前分类'}
        </NativeButton> : null}
      </MaterialLibraryCatalogScope>
      {!library ? <div className="material-library-view-toolbar" role="group" aria-label="筛选素材库">
        <label style={categoryFilterField}><small className="material-library-sort-note">内容类型</small><NativeMenu aria-label="素材库管理形式" style={boundedMenu} value={mode} disabled={disabled} onChange={(event) => { setMode(event.target.value as MaterialNodeContentMode); resetBrowse() }}><option value="all">全部形式</option><option value="modules">仅包含子库</option><option value="direct">仅保存素材</option><option value="mixed">素材与子库</option></NativeMenu></label>
      </div> : null}
      <MaterialLibraryViewControls key={libraryId ?? 'libraries'} preference={viewPreference} onChange={changeView} search={{ value: search, onChange: changeSearch, resultCount: filtered.length, disabled: pending }} />
      {library && movingOpen ? <div className="material-library-batch-bar" role="group" aria-label="迁入素材库">
        <div style={categoryFilterField}><NativeMenu aria-label="选择迁入的已有素材库" style={boundedMenu} value={movingId} onChange={(event) => setMovingId(event.target.value)} disabled={disabled}><option value="">选择要迁入的素材库</option>{movableGroups.map((group) => <option value={group.id} key={group.id}>{groupPath(group)}</option>)}</NativeMenu></div>
        <NativeButton onClick={() => moveGroup(Number(movingId), library.id)} disabled={disabled || !movingId}>确认迁入</NativeButton><NativeButton onClick={() => setMovingOpen(false)} disabled={disabled}>取消</NativeButton>
      </div> : null}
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
    {modeGroup ? <MaterialLibraryModeDialog group={modeGroup} onChange={onChangeGroupMode} onClose={() => setModeGroup(null)} disabled={disabled} /> : null}
    {overview}
    {renderBrowser(catalog, library ? library.categoryId ?? 'unclassified' : filter, selectCategory, library?.id ?? null, enter, libraryOrderDisabled)}
    <NativeContextMenu label={contextMenu ? `${contextMenu.group.name} 操作` : '素材库操作'} open={contextMenu !== null} x={contextMenu?.x ?? 0} y={contextMenu?.y ?? 0} onClose={() => setContextMenu(null)}>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('open')}>打开素材库</NativeButton>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('mode')}>素材库形式</NativeButton>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('rename')}>重命名</NativeButton>
      <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('pin')}>{contextMenu && pinned.has(contextMenu.group.id) ? '取消置顶' : '置顶素材库'}</NativeButton>
      {onCopyGroup ? <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('copy')}>复制素材库</NativeButton> : null}
      {onArchiveGroup ? <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('archive')}>归档素材库</NativeButton> : null}
      {contextMenu && containers.some((group) => hierarchy.canAttach(contextMenu.group.id, group.id) && group.id !== contextMenu.group.parentGroupId) ? <NativeMenu role="menuitem" aria-label="移动素材库至" value="" disabled={disabled} onChange={(event) => menuAction(`move:${event.target.value}`)}><option value="">移动至素材库…</option>{containers.filter((group) => contextMenu && hierarchy.canAttach(contextMenu.group.id, group.id) && group.id !== contextMenu.group.parentGroupId).map((group) => <option value={group.id} key={group.id}>{groupPath(group)}</option>)}</NativeMenu> : null}
      {contextMenu?.group.parentGroupId != null ? <NativeButton role="menuitem" disabled={disabled} onClick={() => menuAction('move:root')}>移出到所属目录</NativeButton> : null}
      <NativeButton variant="danger" role="menuitem" disabled={disabled} onClick={() => menuAction('delete')}>删除素材库</NativeButton>
    </NativeContextMenu>
  </>
}