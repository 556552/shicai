import { Check, ImagePlus, Layers, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { type MouseEvent, useMemo, useRef, useState } from 'react'
import {
  categoryIdForNewGroup,
  materialGroupsForCategory,
  toggleMaterialGroupSelection,
  type MaterialCategoryFilter,
} from '../materialLibraryCategories'
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeTextField,
} from '../ui/native'
import { NativeContextMenu } from '../ui/NativeContextMenu'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import { WorkspaceIcon, WorkspacePageOverview } from './workspaceIdentity'

export type MaterialLibraryWorkspaceProps = {
  backgroundAssetTotalCount: number
  busy: boolean
  categories: MaterialCategory[]
  groups: MaterialGroup[]
  libraryMaterialTotalCount: number
  pageSize: number
  selectedGroup: MaterialGroup | null
  selectedGroupId: number | null
  statusOk: boolean
  onAssignGroups: (groupIds: number[], categoryId: number | null) => Promise<boolean>
  onCreateCategory: (name: string) => Promise<number | null>
  onCreateGroup: (name: string, categoryId: number | null) => Promise<boolean>
  onCreateStarterData: () => void | Promise<void>
  onDeleteCategory: (category: MaterialCategory) => void
  onDeleteGroup: (group: MaterialGroup) => void
  onOpenBackgrounds: () => void
  onOpenGroup: (groupId: number, event?: MouseEvent<HTMLButtonElement>) => void | Promise<void>
  onRenameCategory: (categoryId: number, name: string) => Promise<boolean>
  onRenameGroup: (groupId: number, name: string) => Promise<boolean>
}

/** Owns the transient organizing state so the App shell remains a thin domain orchestrator. */
export function MaterialLibraryWorkspace({
  backgroundAssetTotalCount,
  busy,
  categories,
  groups,
  libraryMaterialTotalCount,
  pageSize,
  selectedGroup,
  selectedGroupId,
  statusOk,
  onAssignGroups,
  onCreateCategory,
  onCreateGroup,
  onCreateStarterData,
  onDeleteCategory,
  onDeleteGroup,
  onOpenBackgrounds,
  onOpenGroup,
  onRenameCategory,
  onRenameGroup,
}: MaterialLibraryWorkspaceProps) {
  const [newGroupName, setNewGroupName] = useState('')
  const [newCategoryName, setNewCategoryName] = useState('')
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState<MaterialCategoryFilter>('all')
  const [organizing, setOrganizing] = useState(false)
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<number>>(() => new Set())
  const [categoryAssignment, setCategoryAssignment] = useState('')
  const [renamingCategoryId, setRenamingCategoryId] = useState<number | null>(null)
  const [renameCategoryValue, setRenameCategoryValue] = useState('')
  const [renamingGroupId, setRenamingGroupId] = useState<number | null>(null)
  const [renameGroupValue, setRenameGroupValue] = useState('')
  const [contextMenu, setContextMenu] = useState<{ group: MaterialGroup; x: number; y: number } | null>(null)
  const createGroupTriggerRef = useRef<HTMLButtonElement | null>(null)
  const createCategoryTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [pagination, setPagination] = useState({ key: `all:${pageSize}`, count: pageSize })
  const effectiveCategoryFilter = typeof categoryFilter === 'number' && !categories.some((category) => category.id === categoryFilter)
    ? 'all'
    : categoryFilter
  const paginationKey = `${effectiveCategoryFilter}:${pageSize}`
  const visibleGroupCount = pagination.key === paginationKey ? pagination.count : pageSize
  const filteredGroups = useMemo(
    () => materialGroupsForCategory(groups, effectiveCategoryFilter),
    [effectiveCategoryFilter, groups],
  )
  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  )
  const unclassifiedCount = useMemo(
    () => groups.filter((group) => group.categoryId == null).length,
    [groups],
  )
  const availableGroupIds = useMemo(() => new Set(groups.map((group) => group.id)), [groups])
  const validSelectedGroupIds = useMemo(
    () => new Set([...selectedGroupIds].filter((id) => availableGroupIds.has(id))),
    [availableGroupIds, selectedGroupIds],
  )
  const visibleGroups = filteredGroups.slice(0, visibleGroupCount)
  const hasMoreGroups = visibleGroupCount < filteredGroups.length
  const onboardingGroup = selectedGroup ?? groups[0] ?? null
  const showOnboarding = !organizing && onboardingGroup !== null && libraryMaterialTotalCount === 0

  function closeGroupCreation() {
    setCreatingGroup(false)
    setNewGroupName('')
    window.requestAnimationFrame(() => createGroupTriggerRef.current?.focus())
  }

  function closeCategoryCreation() {
    setCreatingCategory(false)
    setNewCategoryName('')
    window.requestAnimationFrame(() => createCategoryTriggerRef.current?.focus())
  }

  function showCategory(filter: MaterialCategoryFilter) {
    setCategoryFilter(filter)
    setPagination({ key: `${filter}:${pageSize}`, count: pageSize })
    setSelectedGroupIds(new Set())
    setCategoryAssignment('')
  }

  function toggleOrganizing() {
    setRenamingGroupId(null)
    setRenamingCategoryId(null)
    if (organizing) {
      setSelectedGroupIds(new Set())
      setCategoryAssignment('')
    }
    setOrganizing((current) => !current)
  }

  async function createGroup() {
    const name = newGroupName.trim()
    if (!name) return
    if (await onCreateGroup(name, categoryIdForNewGroup(effectiveCategoryFilter))) {
      closeGroupCreation()
    }
  }

  async function createCategory() {
    const name = newCategoryName.trim()
    if (!name) return
    const categoryId = await onCreateCategory(name)
    if (categoryId === null) return
    closeCategoryCreation()
    showCategory(categoryId)
  }

  async function saveCategoryName() {
    const name = renameCategoryValue.trim()
    if (renamingCategoryId === null || !name) return
    if (!await onRenameCategory(renamingCategoryId, name)) return
    setRenamingCategoryId(null)
    setRenameCategoryValue('')
  }

  async function saveGroupName() {
    const name = renameGroupValue.trim()
    if (renamingGroupId === null || !name) return
    if (!await onRenameGroup(renamingGroupId, name)) return
    setRenamingGroupId(null)
    setRenameGroupValue('')
  }

  async function assignSelectedGroups() {
    if (!validSelectedGroupIds.size || !categoryAssignment) return
    const categoryId = categoryAssignment === 'unclassified' ? null : Number(categoryAssignment)
    if (categoryId !== null && (!Number.isFinite(categoryId) || categoryId <= 0)) return
    if (!await onAssignGroups([...validSelectedGroupIds], categoryId)) return
    setSelectedGroupIds(new Set())
    setCategoryAssignment('')
    setOrganizing(false)
  }

  return (
    <section className="workspace-module-page material-library-page">
      <WorkspacePageOverview
        module="materials"
        eyebrow="内容资产"
        title="素材库"
        description={`${categories.length} 个大类 · ${groups.length} 个素材库 · ${libraryMaterialTotalCount} 条素材`}
        actions={(
          <div className="material-library-header-actions">
            <NativeButton className="native-action-button" type="button" onClick={onOpenBackgrounds}>
              <ImagePlus size={16} />
              <span>背景库 · {backgroundAssetTotalCount}</span>
            </NativeButton>
            <NativeButton
              className={organizing ? 'native-action-button active' : 'native-action-button'}
              type="button"
              aria-pressed={organizing}
              onClick={toggleOrganizing}
              disabled={!groups.length || busy}
            >
              <Layers size={16} />
              <span>{organizing ? '退出整理' : '整理素材库'}</span>
            </NativeButton>
            {creatingGroup ? (
              <div className="material-library-create">
                <NativeTextField
                  value={newGroupName}
                  onChange={(event) => setNewGroupName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void createGroup()
                    if (event.key === 'Escape') closeGroupCreation()
                  }}
                  aria-label="新素材库名称"
                  placeholder="新素材库"
                  disabled={!statusOk || busy}
                  autoFocus
                />
                <NativeButton
                  className="native-icon-action primary"
                  type="button"
                  title="创建素材库"
                  onClick={createGroup}
                  disabled={!newGroupName.trim() || !statusOk || busy}
                >
                  <Check size={18} />
                </NativeButton>
                <NativeButton
                  className="native-icon-action"
                  type="button"
                  title="取消新建素材库"
                  onClick={closeGroupCreation}
                  disabled={busy}
                >
                  <X size={18} />
                </NativeButton>
              </div>
            ) : (
              <NativeButton
                className="native-action-button material-library-create-toggle"
                ref={createGroupTriggerRef}
                type="button"
                title="新建素材库"
                aria-expanded={false}
                onClick={() => setCreatingGroup(true)}
                disabled={!statusOk || busy}
              >
                <Plus size={16} />
                <span>新建素材库</span>
              </NativeButton>
            )}
          </div>
        )}
        summary={{ ariaLabel: '素材库摘要', items: [
          { label: '大类', value: categories.length },
          { label: '素材库', value: groups.length },
          { label: '素材总数', value: libraryMaterialTotalCount },
          { label: '当前选择', value: selectedGroup?.name ?? '未选择', tone: selectedGroup ? 'info' : 'neutral' },
        ] }}
      />

      <div className="material-library-browser">
        <aside className="material-category-sidebar" aria-label="素材库大类">
          <div className="material-category-heading">
            <strong>大类</strong>
            <span>
              <small>{categories.length}</small>
              <NativeButton
                className="native-icon-action compact"
                ref={createCategoryTriggerRef}
                type="button"
                title={creatingCategory ? '取消新建大类' : '新建大类'}
                aria-expanded={creatingCategory}
                onClick={() => {
                  if (creatingCategory) closeCategoryCreation()
                  else setCreatingCategory(true)
                }}
                disabled={!statusOk || busy}
              >
                {creatingCategory ? <X size={15} /> : <Plus size={15} />}
              </NativeButton>
            </span>
          </div>
          {creatingCategory ? (
            <div className="material-category-create">
              <NativeTextField
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void createCategory()
                  if (event.key === 'Escape') closeCategoryCreation()
                }}
                aria-label="新素材库大类名称"
                placeholder="大类名称"
                disabled={!statusOk || busy}
                autoFocus
              />
              <NativeButton
                className="native-icon-action primary compact"
                type="button"
                title="创建大类"
                onClick={createCategory}
                disabled={!newCategoryName.trim() || !statusOk || busy}
              >
                <Check size={16} />
              </NativeButton>
            </div>
          ) : null}
          <div className="material-category-list">
            <CategoryButton
              active={effectiveCategoryFilter === 'all'}
              count={groups.length}
              label="全部素材库"
              onClick={() => showCategory('all')}
            />
            <CategoryButton
              active={effectiveCategoryFilter === 'unclassified'}
              count={unclassifiedCount}
              label="未分类"
              onClick={() => showCategory('unclassified')}
            />
            {categories.map((category) => (
              <div className="material-category-row" key={category.id}>
                {renamingCategoryId === category.id ? (
                  <NativeTextField
                    className="native-inline-input"
                    value={renameCategoryValue}
                    onChange={(event) => setRenameCategoryValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void saveCategoryName()
                      if (event.key === 'Escape') setRenamingCategoryId(null)
                    }}
                    aria-label={`重命名大类 ${category.name}`}
                    autoFocus
                  />
                ) : (
                  <CategoryButton
                    active={effectiveCategoryFilter === category.id}
                    count={category.groupCount}
                    label={category.name}
                    onClick={() => showCategory(category.id)}
                  />
                )}
                {organizing ? <div className="material-category-actions">
                  {renamingCategoryId === category.id ? (
                    <>
                      <NativeButton className="native-icon-action compact" type="button" title="保存大类名称" onClick={saveCategoryName} disabled={busy}>
                        <Check size={14} />
                      </NativeButton>
                      <NativeButton className="native-icon-action compact" type="button" title="取消" onClick={() => setRenamingCategoryId(null)} disabled={busy}>
                        <X size={14} />
                      </NativeButton>
                    </>
                  ) : (
                    <>
                      <NativeButton
                        className="native-icon-action compact"
                        type="button"
                        title="重命名大类"
                        onClick={() => {
                          setRenamingCategoryId(category.id)
                          setRenameCategoryValue(category.name)
                        }}
                        disabled={busy}
                      >
                        <Pencil size={14} />
                      </NativeButton>
                      <NativeButton className="native-icon-action compact danger" type="button" title="删除大类" onClick={() => onDeleteCategory(category)} disabled={busy}>
                        <Trash2 size={14} />
                      </NativeButton>
                    </>
                  )}
                </div> : null}
              </div>
            ))}
          </div>
        </aside>

        <div className={showOnboarding ? 'material-library-catalog onboarding-visible' : 'material-library-catalog'}>
          {organizing ? (
            <div className="material-library-batch-bar" role="group" aria-label="批量整理素材库">
              <strong>已选 {validSelectedGroupIds.size} 个</strong>
              <NativeButton className="native-action-button" type="button" onClick={() => setSelectedGroupIds(new Set(filteredGroups.map((group) => group.id)))} disabled={!filteredGroups.length || busy}>
                全选当前
              </NativeButton>
              <NativeButton className="native-action-button" type="button" onClick={() => setSelectedGroupIds(new Set())} disabled={!validSelectedGroupIds.size || busy}>
                清空选择
              </NativeButton>
              <NativeMenu
                value={categoryAssignment}
                onChange={(event) => setCategoryAssignment(event.target.value)}
                title="选择目标大类"
                aria-label="选择目标大类"
                disabled={!validSelectedGroupIds.size || busy}
              >
                <option value="">归入大类</option>
                <option value="unclassified">未分类</option>
                {categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
              </NativeMenu>
              <NativeButton className="native-action-button primary" type="button" onClick={assignSelectedGroups} disabled={!validSelectedGroupIds.size || !categoryAssignment || busy}>
                <Layers size={16} />
                <span>完成归类</span>
              </NativeButton>
            </div>
          ) : null}

          <div className="material-library-grid" aria-label="素材库列表">
            {filteredGroups.length ? visibleGroups.map((group) => {
              const active = group.id === selectedGroupId
              const selected = validSelectedGroupIds.has(group.id)
              const categoryName = group.categoryId == null ? '未分类' : categoryNames.get(group.categoryId) ?? '未分类'
              return (
                <article
                  className={['material-library-card', active ? 'active' : '', selected ? 'selected' : ''].filter(Boolean).join(' ')}
                  data-material-group-id={group.id}
                  key={group.id}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setContextMenu({ group, x: event.clientX, y: event.clientY })
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                    event.preventDefault()
                    const rect = event.currentTarget.getBoundingClientRect()
                    setContextMenu({ group, x: rect.left + 24, y: rect.top + 24 })
                  }}
                >
                  {renamingGroupId === group.id ? (
                    <div className="material-library-card-main editing">
                      <WorkspaceIcon module="materials" size="card" />
                      <span className="material-library-card-copy">
                        <NativeTextField
                          className="native-inline-input"
                          value={renameGroupValue}
                          onChange={(event) => setRenameGroupValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void saveGroupName()
                            if (event.key === 'Escape') setRenamingGroupId(null)
                          }}
                          aria-label={`重命名素材库 ${group.name}`}
                          autoFocus
                        />
                        <small>{group.enabledCount ?? 0} 可用 / {group.itemCount} 条素材 · {categoryName}</small>
                      </span>
                    </div>
                  ) : organizing ? (
                    <NativeButton
                      className="material-library-card-main selecting"
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedGroupIds((current) => toggleMaterialGroupSelection(current, group.id))}
                      disabled={!statusOk || busy}
                    >
                      <span className="material-library-selection-indicator">{selected ? <Check size={16} /> : null}</span>
                      <MaterialCardCopy active={active} categoryName={categoryName} group={group} />
                    </NativeButton>
                  ) : (
                    <NativeButton
                      className="material-library-card-main"
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={(event) => void onOpenGroup(group.id, event)}
                      disabled={!statusOk || busy}
                    >
                      <WorkspaceIcon module="materials" size="card" />
                      <MaterialCardCopy active={active} categoryName={categoryName} group={group} />
                    </NativeButton>
                  )}
                  {organizing ? (
                    <div className="material-library-card-actions">
                      {renamingGroupId === group.id ? (
                        <>
                          <NativeButton className="native-icon-action compact" type="button" title="保存" onClick={saveGroupName} disabled={busy}><Check size={15} /></NativeButton>
                          <NativeButton className="native-icon-action compact" type="button" title="取消" onClick={() => setRenamingGroupId(null)} disabled={busy}><X size={15} /></NativeButton>
                        </>
                      ) : (
                        <>
                          <NativeButton
                            className="native-icon-action compact"
                            type="button"
                            title="重命名"
                            onClick={() => {
                              setRenamingGroupId(group.id)
                              setRenameGroupValue(group.name)
                            }}
                            disabled={busy}
                          >
                            <Pencil size={15} />
                          </NativeButton>
                          <NativeButton className="native-icon-action compact danger" type="button" title="删除" onClick={() => onDeleteGroup(group)} disabled={busy}><Trash2 size={15} /></NativeButton>
                        </>
                      )}
                    </div>
                  ) : null}
                </article>
              )
            }) : (
              <NativeEmptyState
                className="native-empty-state"
                icon={<WorkspaceIcon module="materials" size="empty" />}
                title={groups.length ? '当前大类还没有素材库' : '还没有素材库'}
                description={groups.length ? '可以进入整理模式，把已有素材库归入这个大类。' : '先创建一个素材库，再导入文本、图片或文档素材。'}
                action={groups.length ? null : (
                  <div className="empty-guide-actions">
                    <NativeButton className="native-action-button primary" type="button" onClick={() => setCreatingGroup(true)} disabled={!statusOk || busy}>
                      <Plus size={16} />
                      <span>创建第一个素材库</span>
                    </NativeButton>
                    <NativeButton className="native-action-button" type="button" onClick={onCreateStarterData} disabled={!statusOk || busy}>
                      <Sparkles size={16} />
                      <span>载入示例数据</span>
                    </NativeButton>
                  </div>
                )}
              />
            )}
          </div>
          <NativeContextMenu
            label={contextMenu ? `${contextMenu.group.name} 操作` : '素材库操作'}
            open={contextMenu !== null}
            x={contextMenu?.x ?? 0}
            y={contextMenu?.y ?? 0}
            onClose={() => setContextMenu(null)}
          >
            <NativeButton role="menuitem" type="button" disabled={!statusOk || busy} onClick={() => {
              const group = contextMenu?.group
              setContextMenu(null)
              if (group) void onOpenGroup(group.id)
            }}>打开素材库</NativeButton>
            <NativeButton role="menuitem" type="button" disabled={busy} onClick={() => {
              const group = contextMenu?.group
              setContextMenu(null)
              if (!group) return
              setRenamingGroupId(group.id)
              setRenameGroupValue(group.name)
            }}>重命名</NativeButton>
            <NativeButton className="danger" role="menuitem" type="button" disabled={busy} onClick={() => {
              const group = contextMenu?.group
              setContextMenu(null)
              if (group) onDeleteGroup(group)
            }}>删除素材库</NativeButton>
          </NativeContextMenu>
          {showOnboarding && onboardingGroup ? (
            <section className="material-library-onboarding" aria-labelledby="material-library-onboarding-title">
              <span>
                <small>开始使用</small>
                <strong id="material-library-onboarding-title">添加第一批素材</strong>
                <p>加入文字、图片或文档，让生成工作区拥有可用内容。</p>
              </span>
              <div className="material-library-onboarding-actions">
                <NativeButton
                  className="native-action-button primary"
                  type="button"
                  onClick={() => void onOpenGroup(onboardingGroup.id)}
                  disabled={!statusOk || busy}
                >
                  <Plus size={16} />
                  <span>添加素材</span>
                </NativeButton>
                <NativeButton className="native-action-button quiet" type="button" onClick={onCreateStarterData} disabled={!statusOk || busy}>
                  <Sparkles size={16} />
                  <span>载入示例</span>
                </NativeButton>
              </div>
            </section>
          ) : null}
          {hasMoreGroups ? (
            <NativeButton
              className="load-more-button material-library-load-more"
              type="button"
              onClick={() => setPagination({
                key: paginationKey,
                count: Math.min(filteredGroups.length, visibleGroupCount + pageSize),
              })}
            >
              继续显示 {Math.min(pageSize, filteredGroups.length - visibleGroupCount)} 个素材库
            </NativeButton>
          ) : null}
        </div>
      </div>
    </section>
  )
}

function CategoryButton({ active, count, label, onClick }: { active: boolean; count: number; label: string; onClick: () => void }) {
  return (
    <NativeButton className={active ? 'material-category-button active' : 'material-category-button'} type="button" aria-current={active ? 'page' : undefined} onClick={onClick}>
      <span>{label}</span>
      <small>{count}</small>
    </NativeButton>
  )
}

function MaterialCardCopy({ active, categoryName, group }: { active: boolean; categoryName: string; group: MaterialGroup }) {
  return (
    <span className="material-library-card-copy">
      <span className="material-library-card-title-line">
        <strong>{group.name}</strong>
        {active ? <em>当前</em> : null}
      </span>
      <small>{group.enabledCount ?? 0} 可用 / {group.itemCount} 条素材 · {categoryName}</small>
    </span>
  )
}
