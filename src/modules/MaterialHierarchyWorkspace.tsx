import { ArrowLeft, ChevronRight, FolderInput, Layers, Plus } from 'lucide-react'
import { useMemo, useRef, useState, type MouseEvent } from 'react'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { NativeButton, NativeCheckbox, NativeEmptyState, NativeMenu, NativeTextField } from '../ui/native'
import { isMaterialGroupContainer, isMaterialGroupUsable, materialHierarchyLibraries, materialHierarchyModules } from '../../shared/materialHierarchy.mjs'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import type { MaterialGroupCreationOptions, MaterialNodeContentMode } from './materialHierarchyTypes'

type Props = {
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  initialCategoryId: number | null
  initialLibraryId?: number | null
  initialLibraryName?: string
  busy: boolean
  statusOk: boolean
  pageSize: number
  onClose: () => void
  onCreateGroup: (name: string, categoryId: number | null, description?: string, options?: MaterialGroupCreationOptions) => Promise<boolean>
  onMoveGroup: (id: number, parentGroupId: number | null, categoryId?: number | null) => Promise<boolean>
  onOpenGroup: (id: number, event?: MouseEvent<HTMLButtonElement>) => void | Promise<void>
  onRenameGroup: (id: number, name: string, description?: string) => Promise<boolean>
  onDeleteGroup: (group: MaterialGroup) => void
  onCopyGroup?: (group: MaterialGroup) => unknown
  onArchiveGroup?: (group: MaterialGroup) => unknown
}

/** 素材库仅管理分类、父库、模块和素材；抽取配置与生成结果由生成模块管理。 */
export function MaterialHierarchyWorkspace({ groups, categories, initialCategoryId, initialLibraryId, initialLibraryName, busy, statusOk, pageSize, onClose, onCreateGroup, onMoveGroup, onOpenGroup, onRenameGroup, onDeleteGroup, onCopyGroup, onArchiveGroup }: Props) {
  const initialLibrary = groups.find((group) => isMaterialGroupContainer(group) && !group.archived
    && (group.id === initialLibraryId || (initialLibraryName !== undefined && group.name === initialLibraryName)))
  const [categoryId, setCategoryId] = useState<number | null>(initialLibrary?.categoryId ?? initialCategoryId)
  const [includeDescendants, setIncludeDescendants] = useState(true)
  const [mode, setMode] = useState<MaterialNodeContentMode>('all')
  const [libraryId, setLibraryId] = useState<number | null>(initialLibrary?.id ?? null)
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newMode, setNewMode] = useState<'direct' | 'modules'>('modules')
  const [movingId, setMovingId] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [createdGroupKey, setCreatedGroupKey] = useState<{ name: string; parentId: number | null } | null>(null)
  const browseContexts = useRef(new Map<number | null, { search: string; visibleCount: number }>())
  const actionPending = useRef(false)
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories), [categories])
  const byId = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])
  const selectedLibrary = byId.get(libraryId ?? 0)
  const library = isMaterialGroupContainer(selectedLibrary) && isMaterialGroupUsable(selectedLibrary, byId) ? selectedLibrary : undefined
  const missingLibrary = libraryId !== null && !library
  const createdGroup = createdGroupKey ? groups.find((group) => group.name === createdGroupKey.name && (group.parentGroupId ?? null) === createdGroupKey.parentId) : undefined
  const libraries = useMemo(() => library ? materialHierarchyModules(groups, library.id)
    : materialHierarchyLibraries(groups, categoryId === null ? null : includeDescendants ? categoryIndex.descendantIds(categoryId) : new Set([categoryId]), mode),
  [groups, categoryId, categoryIndex, includeDescendants, mode, library])
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return query ? libraries.filter((group) => `${group.name} ${group.description ?? ''}`.toLocaleLowerCase().includes(query)) : libraries
  }, [libraries, search])
  const disabled = busy || pending || !statusOk
  const noun = library ? '模块素材库' : '素材库'
  const movableGroups = groups.filter((group) => group.contentMode !== 'modules' && isMaterialGroupUsable(group, byId) && group.parentGroupId !== libraryId)
  const containers = groups.filter((group) => isMaterialGroupContainer(group) && isMaterialGroupUsable(group, byId))

  function resetEditing() {
    setCreating(false); setEditingId(null); setMovingId(''); setError(''); setCreatedGroupKey(null)
  }

  function resetBrowse() {
    setSearch(''); setVisibleCount(pageSize); resetEditing()
  }

  function changeLibrary(nextId: number | null) {
    // 各层独立保留搜索与加载范围，返回时不混用其他父库的浏览条件。
    browseContexts.current.set(libraryId, { search, visibleCount })
    const context = browseContexts.current.get(nextId)
    setLibraryId(nextId); setSearch(context?.search ?? ''); setVisibleCount(context?.visibleCount ?? pageSize); resetEditing()
  }

  function returnToLibraries() { changeLibrary(null) }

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

  function enter(group: MaterialGroup, event: MouseEvent<HTMLButtonElement>) {
    if (!isMaterialGroupContainer(group)) { void onOpenGroup(group.id, event); return }
    changeLibrary(group.id)
  }

  function moveGroup(id: number, parentGroupId: number | null) {
    void manage(async () => {
      if (await onMoveGroup(id, parentGroupId, parentGroupId === null ? library?.categoryId ?? categoryId : undefined)) setMovingId('')
    })
  }

  function createGroup() {
    if (!newName.trim()) return
    void manage(async () => {
      if (await onCreateGroup(newName.trim(), library?.categoryId ?? categoryId, undefined, {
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

  function groupMenu(group: MaterialGroup, currentLibrary = false) {
    return <NativeMenu aria-label={`${group.name} 管理`} value="" disabled={disabled} onChange={(event) => {
      const action = event.target.value
      if (action === 'rename') { setEditingId(group.id); setEditName(group.name) }
      else if (action === 'delete') onDeleteGroup(group)
      else if (action === 'copy') void manage(() => onCopyGroup?.(group))
      else if (action === 'archive') void manage(() => onArchiveGroup?.(group))
      else if (action.startsWith('move:')) moveGroup(group.id, action === 'move:root' ? null : Number(action.slice(5)))
    }}>
      <option value="">{currentLibrary ? '管理当前素材库' : '管理'}</option><option value="rename">重命名</option>
      {onCopyGroup ? <option value="copy">复制</option> : null}{onArchiveGroup ? <option value="archive">归档</option> : null}
      {group.parentGroupId != null ? <option value="move:root">移出为普通素材库</option> : null}
      {!isMaterialGroupContainer(group) ? containers.filter((entry) => entry.id !== group.parentGroupId).map((entry) => <option value={`move:${entry.id}`} key={entry.id}>移入：{groupPath(entry)}</option>) : null}
      <option value="delete">删除</option>
    </NativeMenu>
  }

  function nameEditor(group: MaterialGroup) {
    return <div className="button-row material-library-view-toolbar">
      <NativeTextField aria-label={`编辑${group.parentGroupId == null ? '素材库' : '模块素材库'}名称`} value={editName} onChange={(event) => setEditName(event.target.value)} disabled={disabled} autoFocus />
      <NativeButton onClick={saveName} disabled={disabled || !editName.trim()}>保存</NativeButton><NativeButton onClick={() => setEditingId(null)} disabled={disabled}>取消</NativeButton>
    </div>
  }

  return <div className="dialog-form-fields material-library-catalog" aria-label="素材库结构管理" aria-busy={pending}>
    <header>
      <div className="button-row material-library-view-toolbar">
        <NativeButton onClick={() => { if (libraryId === null) onClose(); else returnToLibraries() }} disabled={disabled}><ArrowLeft size={16} />{libraryId === null ? '返回素材库' : '返回库列表'}</NativeButton>
        <span>{categoryIndex.path(categoryId)}{library ? ` › ${library.name}` : ''}</span>
      </div>
      <h2>{library ? library.name : '素材库与模块管理'}</h2>
      <p>{library ? '管理当前素材库的模块，进入模块可录入和整理素材。' : '普通素材库直接存放素材；模块式素材库先建模块，再在模块内整理素材。'}</p>
    </header>
    {missingLibrary ? <NativeEmptyState title="素材库已移出或不可用" description="返回库列表重新选择。" action={<NativeButton onClick={returnToLibraries}>返回库列表</NativeButton>} /> : <>
      {!library ? <div className="button-row material-library-view-toolbar">
        <label><span>选择分类</span><NativeMenu aria-label="素材库管理分类" value={categoryId ?? ''} disabled={disabled} onChange={(event) => { setCategoryId(event.target.value ? Number(event.target.value) : null); resetBrowse() }}>
          <option value="">未分类</option>{categories.map((category) => <option key={category.id} value={category.id}>{categoryIndex.path(category.id)}</option>)}
        </NativeMenu></label>
        <label><span>素材库形式</span><NativeMenu aria-label="素材库管理形式" value={mode} disabled={disabled} onChange={(event) => { setMode(event.target.value as MaterialNodeContentMode); resetBrowse() }}>
          <option value="all">全部形式</option><option value="modules">模块式素材库</option><option value="direct">普通素材库</option>
        </NativeMenu></label>
        <NativeCheckbox checked={includeDescendants} label="包含子分类" disabled={disabled} onChange={(event) => { setIncludeDescendants(event.target.checked); resetBrowse() }} />
      </div> : <div className="button-row material-library-view-toolbar">
        <Layers size={17} /><strong>{library.moduleCount ?? libraries.length} 个模块 · {library.aggregateItemCount ?? 0} 条素材</strong>
        {editingId === library.id ? nameEditor(library) : null}{groupMenu(library, true)}
      </div>}
      <div className="button-row material-library-view-toolbar">
        <NativeButton onClick={() => { if (creating) setCreating(false); else startCreation() }} disabled={disabled}><Plus size={16} />{creating ? '取消新建' : `新建${noun}`}</NativeButton>
        {library ? <><NativeMenu aria-label="选择迁入的已有素材库" value={movingId} onChange={(event) => setMovingId(event.target.value)} disabled={disabled}>
          <option value="">选择普通库或其他库的模块</option>{movableGroups.map((group) => <option value={group.id} key={group.id}>{groupPath(group)}</option>)}
        </NativeMenu><NativeButton onClick={() => moveGroup(Number(movingId), library.id)} disabled={disabled || !movingId}><FolderInput size={15} />迁入模块</NativeButton></> : null}
      </div>
      {creating ? <div className="dialog-form-fields" role="group" aria-label={`新建${noun}`}><div className="button-row material-library-view-toolbar">
        <NativeTextField aria-label={library ? '新模块素材库名称' : '新素材库名称'} placeholder="名称" value={newName} maxLength={80} onChange={(event) => setNewName(event.target.value)} disabled={disabled} autoFocus onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !event.repeat) createGroup()
        }} />
        {!library ? <NativeMenu aria-label="新建素材库形式" value={newMode} onChange={(event) => setNewMode(event.target.value as 'direct' | 'modules')} disabled={disabled}><option value="modules">模块式素材库（先建模块）</option><option value="direct">普通素材库（直接存放素材）</option></NativeMenu> : null}
        <NativeButton variant="primary" onClick={createGroup} disabled={disabled || !newName.trim()}>创建</NativeButton>
      </div><p className="helper-text">{library ? '模块内直接存放素材，创建后即可进入录入或导入。' : newMode === 'modules' ? '创建后先添加模块素材库，再进入模块录入或导入素材。' : '创建后直接进入素材库，录入或导入素材。'}</p></div> : null}
      {createdGroup ? <div className="button-row material-library-view-toolbar" role="status"><span>已创建「{createdGroup.name}」</span><NativeButton onClick={(event) => enter(createdGroup, event)} disabled={disabled}>{isMaterialGroupContainer(createdGroup) ? '进入添加模块' : '进入录入素材'}</NativeButton></div> : null}
      {error ? <p className="helper-text" role="alert">{error}</p> : null}
      <section aria-label={`${noun}列表`}>
        <div className="button-row material-library-view-toolbar"><h3>{noun}</h3><NativeTextField aria-label={`查找${noun}`} type="search" placeholder={`查找${noun}`} value={search} onChange={(event) => { setSearch(event.target.value); setVisibleCount(pageSize) }} disabled={pending} /></div>
        <div className="material-library-grid">
          {filtered.slice(0, visibleCount).map((group) => <article className="material-library-card" data-hierarchy-node-id={group.id} key={group.id}>
            {editingId === group.id ? <div className="material-library-card-main editing">{nameEditor(group)}</div> : <NativeButton className="material-library-card-main" aria-label={`打开${noun} ${group.name}`} onClick={(event) => enter(group, event)} disabled={disabled}>
              <span className="material-library-card-copy"><strong>{group.name}</strong><small>{isMaterialGroupContainer(group) ? `模块式素材库 · ${group.moduleCount ?? 0} 个模块 · ${group.aggregateItemCount ?? 0} 条素材` : `${group.parentGroupId == null ? '普通素材库' : '模块素材库'} · ${group.itemCount} 条素材`}</small>{group.description ? <small>{group.description}</small> : null}</span><ChevronRight size={14} />
            </NativeButton>}
            <div className="material-library-card-actions">{groupMenu(group)}</div>
          </article>)}
        </div>
        {!filtered.length ? <NativeEmptyState title={search.trim() ? `没有匹配的${noun}` : `当前没有${noun}`} description={search.trim() ? '试试其他名称或说明，或清除搜索查看完整列表。' : library ? '先添加模块，再进入模块录入素材；也可将已有普通库或其他库的模块迁入。' : '可在当前分类新建素材库，或切换分类与形式查看已有素材库。'} action={search.trim() ? <NativeButton onClick={() => { setSearch(''); setVisibleCount(pageSize) }}>清除搜索</NativeButton> : <NativeButton onClick={startCreation} disabled={disabled}>{library ? '添加第一个模块' : '在当前分类新建素材库'}</NativeButton>} /> : null}
        {filtered.length > visibleCount ? <NativeButton onClick={() => setVisibleCount((count) => count + pageSize)}>继续显示 {Math.min(pageSize, filtered.length - visibleCount)} 个</NativeButton> : null}
      </section>
    </>}
  </div>
}