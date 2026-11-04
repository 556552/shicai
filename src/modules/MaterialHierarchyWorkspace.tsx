import { ArrowLeft, ChevronRight, FolderInput, Layers, Plus, Shuffle } from 'lucide-react'
import { useMemo, useRef, useState, type MouseEvent } from 'react'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { NativeButton, NativeCheckbox, NativeEmptyState, NativeMenu, NativeSegmentedControl, NativeTextField } from '../ui/native'
import { MAX_GENERATION_COUNT, type MaterialCategory, type MaterialGroup } from './appSupport'
import {
  createMaterialHierarchyStage, materialHierarchyAvailable, materialHierarchyCandidateIds,
  materialHierarchyLibraries, materialHierarchyModules, materialHierarchyTrace,
  toggleMaterialHierarchyCandidate, type MaterialHierarchyStage,
} from './materialHierarchy'
import type { MaterialGroupCreationOptions, MaterialHierarchyTrace, MaterialNodeContentMode, MaterialNodeDrawRequest, MaterialNodeDrawResult } from './materialHierarchyTypes'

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
  onOpenGroup: (id: number, event?: MouseEvent<HTMLButtonElement>, trace?: MaterialHierarchyTrace) => void | Promise<void>
  onGenerateGroup: (id: number, itemIds?: number[], trace?: MaterialHierarchyTrace) => void | Promise<boolean>
  onDrawNodes: (request: MaterialNodeDrawRequest) => Promise<MaterialNodeDrawResult>
  onRenameGroup: (id: number, name: string, description?: string) => Promise<boolean>
  onDeleteGroup: (group: MaterialGroup) => void
  onCopyGroup?: (group: MaterialGroup) => unknown
  onArchiveGroup?: (group: MaterialGroup) => unknown
}

/** 逐层工作区只管理浏览与候选选择，素材正文及最终抽样继续复用既有素材页和生成器。 */
export function MaterialHierarchyWorkspace({ groups, categories, initialCategoryId, initialLibraryId, initialLibraryName, busy, statusOk, pageSize, onClose, onCreateGroup, onMoveGroup, onOpenGroup, onGenerateGroup, onDrawNodes, onRenameGroup, onDeleteGroup, onCopyGroup, onArchiveGroup }: Props) {
  const initialLibrary = groups.find((group) => group.contentMode === 'modules'
    && (group.id === initialLibraryId || (initialLibraryName !== undefined && group.name === initialLibraryName)))
  const [categoryId, setCategoryId] = useState<number | null>(initialLibrary?.categoryId ?? initialCategoryId)
  const [includeDescendants, setIncludeDescendants] = useState(true)
  const [mode, setMode] = useState<MaterialNodeContentMode>('modules')
  const [libraryId, setLibraryId] = useState<number | null>(initialLibrary?.id ?? null)
  const [libraryTrace, setLibraryTrace] = useState<MaterialHierarchyTrace | null>(initialLibrary ? materialHierarchyTrace(initialLibrary.categoryId ?? null, initialLibrary.id) : null)
  const [libraryStage, setLibraryStage] = useState(createMaterialHierarchyStage)
  const [moduleStages, setModuleStages] = useState<Record<number, MaterialHierarchyStage>>({})
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [drawing, setDrawing] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newMode, setNewMode] = useState<'direct' | 'modules'>('modules')
  const [movingId, setMovingId] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const actionPending = useRef(false)
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories), [categories])
  const library = groups.find((group) => group.id === libraryId && group.contentMode === 'modules' && !group.archived)
  const missingLibrary = libraryId !== null && !library
  const currentStage = library ? moduleStages[library.id] ?? createMaterialHierarchyStage() : libraryStage
  const candidates = useMemo(() => library
    ? materialHierarchyModules(groups, library.id)
    : materialHierarchyLibraries(groups, categories, categoryId, includeDescendants, mode), [groups, categories, categoryId, includeDescendants, mode, library])
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return query ? candidates.filter((group) => `${group.name} ${group.description ?? ''}`.toLocaleLowerCase().includes(query)) : candidates
  }, [candidates, search])
  const availableCandidates = candidates.filter(materialHierarchyAvailable)
  const selectedIds = materialHierarchyCandidateIds(currentStage, candidates)
  const selectedCount = selectedIds?.length ?? availableCandidates.length
  const disabled = busy || drawing || !statusOk
  const noun = library ? '模块素材库' : '素材库'
  const currentTrace = libraryTrace ?? (library ? materialHierarchyTrace(library.categoryId ?? null, library.id) : null)
  const movableGroups = groups.filter((group) => group.contentMode !== 'modules' && !group.archived && group.parentGroupId !== libraryId)
  const containers = groups.filter((group) => group.contentMode === 'modules' && !group.archived)
  const currentResult = currentStage.result?.nodes ?? []

  function updateStage(patch: Partial<MaterialHierarchyStage>) {
    const next = { ...currentStage, ...patch }
    if (library) setModuleStages((current) => ({ ...current, [library.id]: next }))
    else setLibraryStage(next)
  }

  function resetCategory(nextCategoryId: number | null, nextMode = mode, descendants = includeDescendants) {
    setCategoryId(nextCategoryId)
    setMode(nextMode)
    setIncludeDescendants(descendants)
    setLibraryStage(createMaterialHierarchyStage())
    setSearch('')
    setVisibleCount(pageSize)
    setError('')
  }

  function returnToCategory() {
    setLibraryId(null)
    setLibraryTrace(null)
    setSearch('')
    setVisibleCount(pageSize)
    setCreating(false)
    setEditingId(null)
    setError('')
  }

  function traceFor(group: MaterialGroup, drawn: boolean): MaterialHierarchyTrace {
    if (!library) return { ...materialHierarchyTrace(group.categoryId ?? null, group.id, drawn ? libraryStage : undefined), libraryCategoryId: categoryId, libraryIncludeDescendants: includeDescendants, libraryContentMode: mode }
    const moduleTrace = materialHierarchyTrace(library.categoryId ?? null, library.id, undefined, group.id, drawn ? currentStage : undefined)
    return { ...moduleTrace, ...currentTrace, moduleId: group.id, moduleSelection: moduleTrace.moduleSelection, moduleSeed: moduleTrace.moduleSeed, modulePoolHash: moduleTrace.modulePoolHash, moduleDrawnIds: moduleTrace.moduleDrawnIds, moduleCount: moduleTrace.moduleCount, moduleAllowRepeat: moduleTrace.moduleAllowRepeat, moduleCandidateIds: moduleTrace.moduleCandidateIds }
  }

  async function enter(group: MaterialGroup, drawn: boolean, event?: MouseEvent<HTMLButtonElement>) {
    const trace = traceFor(group, drawn)
    if (group.contentMode !== 'modules') {
      await onOpenGroup(group.id, event, trace)
      return
    }
    setLibraryId(group.id)
    setLibraryTrace(trace)
    setSearch('')
    setVisibleCount(pageSize)
    setCreating(false)
    setError('')
  }

  async function draw() {
    if (actionPending.current || disabled) return
    const count = Number(currentStage.count)
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_GENERATION_COUNT) {
      setError(`抽取数量必须为 1 至 ${MAX_GENERATION_COUNT} 的整数`)
      return
    }
    if (!selectedCount) { setError(`请至少选择一个可用${noun}`); return }
    if (!currentStage.allowRepeat && count > selectedCount) { setError(`不重复模式最多抽取 ${selectedCount} 个${noun}`); return }
    actionPending.current = true
    setDrawing(true)
    setError('')
    try {
      const result = await onDrawNodes({
        source: library ? { kind: 'library', groupId: library.id } : { kind: 'category', categoryId, includeDescendants, contentMode: mode },
        target: library ? 'module' : 'library', candidateIds: selectedIds,
        count, seed: currentStage.seed.trim() || undefined, allowRepeat: currentStage.allowRepeat,
      })
      updateStage({ result, selectedIds: selectedIds ?? null })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `抽取${noun}失败，请重试`)
    } finally { actionPending.current = false; setDrawing(false) }
  }

  async function createGroup() {
    if (!newName.trim() || actionPending.current || disabled) return
    actionPending.current = true
    setError('')
    try {
      if (await onCreateGroup(newName.trim(), library?.categoryId ?? categoryId, undefined, {
        contentMode: library ? 'direct' : newMode, parentGroupId: library?.id ?? null, openAfterCreate: false,
      })) { setNewName(''); setCreating(false) }
    } catch (reason) { setError(reason instanceof Error ? reason.message : '创建失败，请重试') }
    finally { actionPending.current = false }
  }

  async function moveGroup(id: number, parentGroupId: number | null) {
    if (actionPending.current || disabled) return
    actionPending.current = true
    setError('')
    try {
      if (await onMoveGroup(id, parentGroupId, parentGroupId === null ? library?.categoryId ?? categoryId : undefined)) setMovingId('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : '移动失败，请重试') }
    finally { actionPending.current = false }
  }

  async function saveName() {
    if (editingId === null || !editName.trim() || disabled) return
    const group = groups.find((entry) => entry.id === editingId)
    if (group && await onRenameGroup(group.id, editName.trim(), group.description)) setEditingId(null)
  }

  function renderNode(group: MaterialGroup, index: number, drawn = false) {
    const current = groups.find((entry) => entry.id === group.id && !entry.archived)
    const valid = current && candidates.some((candidate) => candidate.id === current.id)
    const node = current ?? group
    const available = Boolean(valid && materialHierarchyAvailable(node))
    const selected = currentStage.selectedIds === null ? available : Boolean(selectedIds?.includes(group.id))
    return <article className="material-hierarchy-node material-library-card" data-hierarchy-node-id={group.id} key={`${group.id}:${index}`}>
      {!drawn ? <NativeCheckbox checked={selected} disabled={disabled || !available} aria-label={`选择${noun} ${group.name}`} onChange={() => updateStage(toggleMaterialHierarchyCandidate(currentStage, candidates, group.id))} /> : <span className="material-hierarchy-order">{index + 1}</span>}
      <div className="material-hierarchy-node-copy material-library-card-copy">
        {editingId === group.id ? <div className="material-hierarchy-actions button-row material-library-view-toolbar">
          <NativeTextField aria-label={`编辑${noun}名称`} value={editName} onChange={(event) => setEditName(event.target.value)} disabled={disabled} autoFocus />
          <NativeButton onClick={saveName} disabled={disabled || !editName.trim()}>保存</NativeButton>
          <NativeButton onClick={() => setEditingId(null)} disabled={disabled}>取消</NativeButton>
        </div> : <strong>{node.name}</strong>}
        <small>{node.contentMode === 'modules'
          ? `${node.availableModuleCount ?? 0} 个可用模块 / ${node.moduleCount ?? 0} 个模块 · ${node.aggregateEnabledCount ?? 0} 条可用素材`
          : `${node.enabledCount ?? 0} 可用 / ${node.itemCount} 条素材 · ${library ? library.name : '普通素材库'}`}{valid ? '' : ' · 已移出或不可用'}</small>
        {node.description ? <small>{node.description}</small> : null}
      </div>
      <div className="material-hierarchy-actions button-row material-library-view-toolbar">
        <NativeButton onClick={(event) => enter(node, drawn, event)} disabled={disabled || !valid}>{node.contentMode === 'modules' ? '进入模块' : '查看素材'}<ChevronRight size={14} /></NativeButton>
        {node.contentMode !== 'modules' ? <NativeButton variant="primary" onClick={() => onGenerateGroup(node.id, undefined, traceFor(node, drawn))} disabled={disabled || !available}>生成素材</NativeButton> : null}
        {!drawn ? <NativeMenu aria-label={`${node.name} 管理`} value="" disabled={disabled || !valid} onChange={(event) => {
          const action = event.target.value
          if (action === 'rename') { setEditingId(node.id); setEditName(node.name) }
          else if (action === 'delete') onDeleteGroup(node)
          else if (action === 'copy') void onCopyGroup?.(node)
          else if (action === 'archive') void onArchiveGroup?.(node)
          else if (action.startsWith('move:')) void moveGroup(node.id, action === 'move:root' ? null : Number(action.slice(5)))
        }}>
          <option value="">管理</option>
          <option value="rename">重命名</option>
          {onCopyGroup ? <option value="copy">复制</option> : null}
          {onArchiveGroup ? <option value="archive">归档</option> : null}
          {library ? <option value="move:root">移出为普通素材库</option> : null}
          {node.contentMode !== 'modules' ? containers.filter((entry) => entry.id !== node.parentGroupId).map((entry) => <option value={`move:${entry.id}`} key={entry.id}>移入：{entry.name}</option>) : null}
          <option value="delete">删除</option>
        </NativeMenu> : null}
      </div>
    </article>
  }

  return <div className="material-hierarchy-workspace dialog-form-fields material-library-catalog" aria-label="逐层随机工作区" aria-busy={drawing}>
    <header className="material-hierarchy-header">
      <div className="material-hierarchy-actions button-row material-library-view-toolbar">
        <NativeButton onClick={libraryId === null ? onClose : returnToCategory} disabled={disabled}><ArrowLeft size={16} />{libraryId === null ? '返回素材库' : '返回分类抽库'}</NativeButton>
        <span>{categoryIndex.path(categoryId)}{library ? ` › ${library.name}` : ''}</span>
      </div>
      <h2>{library ? library.name : '分类抽库与逐层随机'}</h2>
      <p>{library ? '先抽取或手动进入模块素材库，再从模块的全部或指定素材中生成。' : '保留普通素材库的使用方式；模块式素材库支持分类 → 素材库 → 模块素材库 → 素材。'}</p>
    </header>
    {missingLibrary ? <NativeEmptyState title="素材库已移出或不可用" description="返回分类重新选择；本轮其他层级的选择仍会保留。" action={<NativeButton onClick={returnToCategory}>返回分类</NativeButton>} /> : <>
      {!library ? <div className="material-hierarchy-scope button-row material-library-view-toolbar">
        <label><span>选择分类</span><NativeMenu aria-label="逐层随机分类" value={categoryId ?? ''} disabled={disabled} onChange={(event) => resetCategory(event.target.value ? Number(event.target.value) : null)}>
          <option value="">未分类</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{categoryIndex.path(category.id)}</option>)}
        </NativeMenu></label>
        <label><span>素材库形式</span><NativeMenu aria-label="抽取素材库形式" value={mode} disabled={disabled} onChange={(event) => resetCategory(categoryId, event.target.value as MaterialNodeContentMode)}>
          <option value="modules">模块式素材库</option><option value="direct">普通素材库</option><option value="all">全部形式</option>
        </NativeMenu></label>
        <NativeCheckbox checked={includeDescendants} label="包含子分类" disabled={disabled} onChange={(event) => resetCategory(categoryId, mode, event.target.checked)} />
      </div> : <div className="material-hierarchy-actions button-row material-library-view-toolbar">
        <Layers size={17} /><strong>{library.moduleCount ?? candidates.length} 个模块 · {library.aggregateEnabledCount ?? 0} 条可用素材</strong>
        {editingId === library.id ? <>
          <NativeTextField aria-label="编辑当前素材库名称" value={editName} onChange={(event) => setEditName(event.target.value)} disabled={disabled} autoFocus />
          <NativeButton onClick={saveName} disabled={disabled || !editName.trim()}>保存</NativeButton><NativeButton onClick={() => setEditingId(null)} disabled={disabled}>取消</NativeButton>
        </> : null}
        <NativeMenu aria-label={`${library.name} 管理`} value="" disabled={disabled} onChange={(event) => {
          const action = event.target.value
          if (action === 'rename') { setEditingId(library.id); setEditName(library.name) }
          else if (action === 'copy') void onCopyGroup?.(library)
          else if (action === 'archive') void onArchiveGroup?.(library)
          else if (action === 'delete') onDeleteGroup(library)
        }}>
          <option value="">管理当前素材库</option><option value="rename">重命名</option>
          {onCopyGroup ? <option value="copy">复制</option> : null}{onArchiveGroup ? <option value="archive">归档</option> : null}
          <option value="delete">删除</option>
        </NativeMenu>
        <NativeButton variant="primary" disabled={disabled || !materialHierarchyAvailable(library)} onClick={() => onGenerateGroup(library.id, undefined, currentTrace ?? undefined)}>从所有模块素材生成</NativeButton>
      </div>}
      <div className="material-hierarchy-actions button-row material-library-view-toolbar">
        <NativeButton onClick={() => { setCreating(!creating); setNewName('') }} disabled={disabled}><Plus size={16} />{creating ? '取消新建' : `新建${library ? '模块素材库' : '素材库'}`}</NativeButton>
        {library ? <><NativeMenu aria-label="选择迁入的已有素材库" value={movingId} onChange={(event) => setMovingId(event.target.value)} disabled={disabled}>
          <option value="">选择已有普通库迁入</option>
          {movableGroups.map((group) => <option value={group.id} key={group.id}>{group.name}{group.parentGroupId ? '（其他库的模块）' : ''}</option>)}
        </NativeMenu><NativeButton onClick={() => moveGroup(Number(movingId), library.id)} disabled={disabled || !movingId}><FolderInput size={15} />迁入模块</NativeButton></> : null}
      </div>
      {creating ? <div className="material-hierarchy-create button-row material-library-view-toolbar" role="group" aria-label={`新建${library ? '模块素材库' : '素材库'}`}>
        <NativeTextField aria-label={library ? '新模块素材库名称' : '逐层新素材库名称'} placeholder="名称" value={newName} maxLength={80} onChange={(event) => setNewName(event.target.value)} disabled={disabled} autoFocus onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !event.repeat) void createGroup()
        }} />
        {!library ? <NativeMenu aria-label="新建素材库形式" value={newMode} onChange={(event) => setNewMode(event.target.value as 'direct' | 'modules')} disabled={disabled}><option value="modules">模块式素材库</option><option value="direct">普通素材库</option></NativeMenu> : null}
        <NativeButton variant="primary" onClick={createGroup} disabled={disabled || !newName.trim()}>创建</NativeButton>
      </div> : null}
      <section className="material-hierarchy-draw material-library-card" aria-label={`随机抽取${noun}`}>
        <div className="material-hierarchy-actions button-row material-library-view-toolbar">
          <NativeSegmentedControl label={`${noun}候选范围`} value={currentStage.selectedIds === null ? 'all' : 'selected'} onChange={(value) => updateStage({ selectedIds: value === 'all' ? null : availableCandidates.map((group) => group.id), result: null })} options={[{ value: 'all', label: '全部可用', disabled }, { value: 'selected', label: '指定候选', disabled }]} />
          <span>当前 {selectedCount} 个可用候选</span>
          {currentStage.selectedIds !== null && currentStage.selectedIds.length > selectedCount ? <span role="status">{currentStage.selectedIds.length - selectedCount} 个已选候选已失效，请检查当前范围。</span> : null}
          {currentStage.selectedIds !== null ? <NativeButton disabled={disabled} onClick={() => updateStage({ selectedIds: [], result: null })}>清空候选选择</NativeButton> : null}
        </div>
        <div className="material-hierarchy-scope button-row material-library-view-toolbar">
          <label><span>抽取{noun}数量</span><NativeTextField aria-label={`抽取${noun}数量`} type="number" min={1} max={MAX_GENERATION_COUNT} step={1} value={currentStage.count} onChange={(event) => updateStage({ count: event.target.value, result: null })} disabled={disabled} /></label>
          <label><span>固定种子（可选）</span><NativeTextField aria-label={`${noun}固定种子`} value={currentStage.seed} maxLength={200} onChange={(event) => updateStage({ seed: event.target.value, result: null })} disabled={disabled} /></label>
          <NativeCheckbox label="允许重复" checked={currentStage.allowRepeat} onChange={(event) => updateStage({ allowRepeat: event.target.checked, result: null })} disabled={disabled} />
          <NativeButton variant="primary" onClick={draw} disabled={disabled || !selectedCount} busy={drawing}><Shuffle size={16} />随机抽取{noun}</NativeButton>
        </div>
        <small>每层对当前同级候选等概率抽取；进入结果后再选择下一层，不自动拼装各模块内容。</small>
      </section>
      {error ? <p className="material-hierarchy-error" role="alert">{error}</p> : null}
      {currentStage.result ? <section className="material-hierarchy-result material-library-card" aria-label={`${noun}抽取结果`}>
        <div className="material-hierarchy-actions button-row material-library-view-toolbar"><strong>本轮抽中 {currentResult.length} 个{noun}</strong><small>候选 {currentStage.result.meta.candidateCount} 个 · {currentStage.result.meta.seed ? '固定种子' : '安全随机'}</small></div>
        {currentResult.map((group, index) => renderNode(group, index, true))}
      </section> : null}
      <section className="material-hierarchy-candidates dialog-form-fields" aria-label={`${noun}候选列表`}>
        <div className="material-hierarchy-actions button-row material-library-view-toolbar"><h3>{noun}候选</h3><NativeTextField aria-label={`查找${noun}`} type="search" placeholder={`查找${noun}`} value={search} onChange={(event) => { setSearch(event.target.value); setVisibleCount(pageSize) }} disabled={drawing} /><small>搜索只改变显示，已选候选继续参与抽取</small></div>
        {filtered.length ? filtered.slice(0, visibleCount).map((group, index) => renderNode(group, index)) : <NativeEmptyState title={search ? '没有匹配的素材库' : `当前没有${noun}`} description={library ? '可新建模块素材库，或迁入已有普通素材库。' : '选择其他分类、素材库形式，或新建素材库。'} />}
        {filtered.length > visibleCount ? <NativeButton onClick={() => setVisibleCount((count) => count + pageSize)}>继续显示 {Math.min(pageSize, filtered.length - visibleCount)} 个</NativeButton> : null}
      </section>
    </>}
  </div>
}