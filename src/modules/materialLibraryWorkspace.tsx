import { Archive, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, FolderInput, ImagePlus, Layers, MoreHorizontal, Network, Pencil, Pin, PinOff, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  lazy,
  startTransition,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import '../styles/apple-category-outline.css'
import '../styles/apple-material-category-tree.css'
import '../styles/apple-material-library-view.css'
import {
  categoryIdForNewGroup,
  createMaterialCategoryIndex,
  materialGroupsForCategory,
  toggleMaterialGroupSelection,
  type MaterialCategoryFilter,
} from '../materialLibraryCategories'
import {
  CategoryOutline,
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import { useMobileTabBarLayout } from './useAppEnvironment'
import { NativeContextMenu } from '../ui/NativeContextMenu'
import { MaterialLibraryModeDialog } from './MaterialLibraryModeDialog'
import { MaterialLibraryModeField } from './MaterialLibraryModeField'
import { materialLibraryCountLabel, newMaterialLibraryMode, type MaterialLibraryMode, type MaterialLibraryModeChange } from './materialLibraryModes'
import type { DbConfig, MaterialCategory, MaterialGroup } from './appSupport'
import { canContainMaterialGroups, canStoreMaterialItems } from '../../shared/materialHierarchy.mjs'
import type { MaterialGroupCreationOptions, MaterialHierarchyLibraryRequest } from './materialHierarchyTypes'
import { materialLibraryScrollContainer, readMaterialLibraryScroll, restoreMaterialLibraryScroll, type MaterialLibraryScrollPosition } from './materialLibraryNavigationScroll'
import {
  readMaterialCategoryParentPreference,
  removeMaterialCategoryParentPreference,
  resolveMaterialCategoryParentPreference,
  writeMaterialCategoryParentPreference,
} from './materialCategoryCreationPreference'
import {
  MATERIAL_CATEGORY_SIDEBAR_DEFAULT_WIDTH,
  MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH,
  MATERIAL_CATEGORY_SIDEBAR_MIN_WIDTH,
  clampMaterialCategorySidebarWidth,
} from './materialCategoryOutlinePreference'
import { useMaterialCategoryOutlinePreference } from './useMaterialCategoryOutlinePreference'
import { materialCategoryReorder } from './materialCategoryOrdering'
import { orderMaterialGroups } from './materialGroupOrdering'
import { materialLibraryOutlineIndex, materialLibraryOutlineNodes } from './materialLibraryOutline'
import { filterMaterialLibraryGroups, sortMaterialLibraryGroups, type MaterialLibraryViewPreference } from './materialLibraryView'
import { useMaterialLibraryViewPreference } from './useMaterialLibraryViewPreference'
import { MaterialLibraryCatalogScope, MaterialLibraryListHeading, MaterialLibraryRowMetadata, MaterialLibraryViewControls } from './MaterialLibraryViewControls'
import { MaterialLibraryCreateDialog } from './MaterialLibraryCreateDialog'
import { MaterialLibraryCardActions, MaterialLibraryCardButton } from './MaterialLibraryCard'
import { useMaterialLibraryReorder, type MaterialLibraryReorderAction } from './useMaterialLibraryReorder'
import { DeferredDialog } from './deferredDialogLoading'
import { ReorderHandle } from '../ui/ReorderHandle'
import { WorkspaceIcon, WorkspacePageOverview } from './workspaceIdentity'

const loadMaterialArchiveDialog = (retry: boolean) => (retry ? import('./MaterialArchiveDialog?retry') : import('./MaterialArchiveDialog')).then((module) => module.MaterialArchiveDialog)
const MaterialHierarchyWorkspace = lazy(() => import('./MaterialHierarchyWorkspace').then((module) => ({ default: module.MaterialHierarchyWorkspace })))
const loadMaterialGraphWorkbench = (retry: boolean) => (retry ? import('./materialGraphWorkbench?retry') : import('./materialGraphWorkbench')).then((module) => module.MaterialGraphWorkbench)

export type MaterialLibraryWorkspaceProps = {
  backgroundAssetTotalCount: number
  busy: boolean
  categories: MaterialCategory[]
  dbConfig: DbConfig
  groups: MaterialGroup[]
  libraryMaterialTotalCount: number
  pageSize: number
  runningImportCount: number
  selectedGroup: MaterialGroup | null
  selectedGroupId: number | null
  requestedLibrary?: MaterialHierarchyLibraryRequest | null
  onCurrentLibraryChange?: (id: number | null) => void
  statusOk: boolean
  onAssignGroups: (groupIds: number[], categoryId: number | null) => Promise<boolean>
  onCreateCategory: (name: string, parentId: number | null) => Promise<number | null>
  onCreateGroup: (name: string, categoryId: number | null, description?: string, options?: MaterialGroupCreationOptions) => Promise<boolean>
  onCreateStarterData: () => void | Promise<void>
  onDeleteCategory: (category: MaterialCategory) => void
  onDeleteGroup: (group: MaterialGroup) => void
  onCopyGroup?: (group: MaterialGroup) => unknown
  onArchiveGroup?: (group: MaterialGroup) => unknown
  onRestoreArchivedGroup?: (id: number) => Promise<boolean>
  onOpenBackgrounds: () => void
  onOpenGroup: (groupId: number, event?: MouseEvent<HTMLButtonElement>) => void | Promise<void>
  onChangeGroupMode: MaterialLibraryModeChange
  onMoveGroup: (id: number, parentGroupId: number | null, categoryId?: number | null) => Promise<boolean>
  onOpenImportTasks: () => void
  onRenameCategory: (categoryId: number, name: string) => Promise<boolean>
  onMoveCategory: (categoryId: number, parentId: number | null, beforeCategoryId?: number | null) => Promise<boolean>
  onRenameGroup: (groupId: number, name: string, description?: string) => Promise<boolean>
  onTogglePinCategory: (categoryId: number) => Promise<boolean>
  pinnedCategoryIds: number[]
  onTogglePinGroup: (groupId: number) => void | Promise<boolean>
  pinnedGroupIds: number[]
  groupOrderIds: number[]
  onReorderGroup: MaterialLibraryReorderAction
}

/** Owns the transient organizing state so the App shell remains a thin domain orchestrator. */
export function MaterialLibraryWorkspace({
  backgroundAssetTotalCount,
  busy,
  categories,
  dbConfig,
  groups,
  libraryMaterialTotalCount,
  pageSize,
  runningImportCount,
  selectedGroup,
  selectedGroupId,
  requestedLibrary,
  onCurrentLibraryChange,
  statusOk,
  onAssignGroups,
  onCreateCategory,
  onCreateGroup,
  onCreateStarterData,
  onDeleteCategory,
  onDeleteGroup,
  onCopyGroup,
  onArchiveGroup,
  onRestoreArchivedGroup,
  onOpenBackgrounds,
  onOpenGroup,
  onMoveGroup,
  onChangeGroupMode,
  onOpenImportTasks,
  onRenameCategory,
  onMoveCategory,
  onRenameGroup,
  onTogglePinGroup,
  onTogglePinCategory,
  pinnedCategoryIds,
  pinnedGroupIds,
  groupOrderIds,
  onReorderGroup,
}: MaterialLibraryWorkspaceProps) {
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupDescription, setNewGroupDescription] = useState('')
  const [newGroupContentMode, setNewGroupContentMode] = useState<MaterialLibraryMode>(() => newMaterialLibraryMode())
  const [modeGroup, setModeGroup] = useState<MaterialGroup | null>(null)
  const [hierarchyContext, setHierarchyContext] = useState<{ categoryFilter: MaterialCategoryFilter; libraryId?: number; requestVersion?: number; creationVersion?: number; focusOutline?: boolean; initialBrowseScroll?: MaterialLibraryScrollPosition } | null>(null)
  const pageRef = useRef<HTMLElement | null>(null)
  const navigationLayout = useRef({ width: 0, headerHeight: 0, pageScroll: 0, outlineScroll: 0 })
  const overviewScroll = useRef({ page: 0, list: 0 })
  const showHierarchy = (context: typeof hierarchyContext) => {
    if (!hierarchyContext && context) Object.assign(overviewScroll.current, readMaterialLibraryScroll(pageRef.current))
    startTransition(() => setHierarchyContext(context && !hierarchyContext ? { ...context, initialBrowseScroll: { ...overviewScroll.current } } : context))
  }
  const [handledLibraryRequest, setHandledLibraryRequest] = useState<number | null>(null)
  const [newGroupCategoryId, setNewGroupCategoryId] = useState<number | null>(null)
  const [newGroupParentId, setNewGroupParentId] = useState<number | null>(null)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryParentId, setNewCategoryParentId] = useState<number | null>(null)
  const [creatingGroup, setCreatingGroup] = useState(false)
  const compact = useMobileTabBarLayout()
  const [categoriesCollapsed, setCategoriesCollapsed] = useState(false)
  const [toolsMenu, setToolsMenu] = useState<{ x: number; y: number; trigger: HTMLButtonElement } | null>(null)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState<MaterialCategoryFilter>('all')
  const [includeDescendants, setIncludeDescendants] = useState(true)
  const [catalogSearch, setCatalogSearch] = useState('')
  const [organizing, setOrganizing] = useState(false)
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<number>>(() => new Set())
  const [categoryAssignment, setCategoryAssignment] = useState('')
  const [categoryMenu, setCategoryMenu] = useState<{ categoryId: number; x: number; y: number; trigger: HTMLButtonElement } | null>(null)
  const [movingCategoryId, setMovingCategoryId] = useState<number | null>(null)
  const [renamingCategoryId, setRenamingCategoryId] = useState<number | null>(null)
  const [renameCategoryValue, setRenameCategoryValue] = useState('')
  const [renamingGroupId, setRenamingGroupId] = useState<number | null>(null)
  const [renameGroupValue, setRenameGroupValue] = useState('')
  const [renameGroupDescription, setRenameGroupDescription] = useState('')
  const [contextMenu, setContextMenu] = useState<{ group: MaterialGroup; x: number; y: number } | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [graphWorkbenchOpen, setGraphWorkbenchOpen] = useState(false)
  const newCategoryNameRef = useRef<HTMLInputElement | null>(null)
  const createCategoryTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [outlineBranches, setOutlineBranches] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const sidebarResizeRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)
  const pinnedCategorySet = useMemo(() => new Set(pinnedCategoryIds), [pinnedCategoryIds])
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories, pinnedCategorySet), [categories, pinnedCategorySet])
  const categoryOrderSiblings = useMemo(() => {
    // 每组只分区一次，上下移动与菜单边界共用同一份可排序兄弟列表。
    const byId = new Map<number, MaterialCategory[]>()
    for (const children of categoryIndex.children.values()) {
      const pinned = children.filter((category) => pinnedCategorySet.has(category.id))
      const regular = children.filter((category) => !pinnedCategorySet.has(category.id))
      for (const category of children) byId.set(category.id, pinnedCategorySet.has(category.id) ? pinned : regular)
    }
    return byId
  }, [categoryIndex, pinnedCategorySet])
  const menuCategory = categories.find((category) => category.id === categoryMenu?.categoryId)
  const menuCategorySiblings = menuCategory ? categoryOrderSiblings.get(menuCategory.id) ?? [] : []
  const categoryWritePending = useRef(false)
  const [savingCategoryOrder, setSavingCategoryOrder] = useState(false)
  const categoryOrderDisabled = busy || !statusOk || savingCategoryOrder
  const outlinePreference = useMaterialCategoryOutlinePreference(dbConfig, 'library', categories, categoryIndex)
  const { preference: viewPreference, setPreference: setViewPreference } = useMaterialLibraryViewPreference(dbConfig)
  const sidebarWidth = outlinePreference.sidebarWidth
  const rememberedCategoryParent = readMaterialCategoryParentPreference(dbConfig)
  const [pagination, setPagination] = useState({ key: `all:${includeDescendants}:${viewPreference.sort}:${pageSize}`, count: pageSize })
  const effectiveCategoryFilter = typeof categoryFilter === 'number' && !categories.some((category) => category.id === categoryFilter)
    ? 'all'
    : categoryFilter
  const paginationKey = `${effectiveCategoryFilter}:${includeDescendants}:${viewPreference.sort}:${pageSize}`
  const visibleGroupCount = pagination.key === paginationKey ? pagination.count : pageSize
  const pinnedGroupSet = useMemo(() => new Set(pinnedGroupIds), [pinnedGroupIds])
  const orderedGroups = useMemo(
    () => sortMaterialLibraryGroups(orderMaterialGroups(groups.filter((group) => group.parentGroupId == null), pinnedGroupIds, groupOrderIds), viewPreference.sort, pinnedGroupSet),
    [groups, pinnedGroupIds, groupOrderIds, viewPreference.sort, pinnedGroupSet],
  )
  const scopedGroups = useMemo(
    () => materialGroupsForCategory(orderedGroups, effectiveCategoryFilter, categories, includeDescendants, categoryIndex),
    [categories, categoryIndex, effectiveCategoryFilter, orderedGroups, includeDescendants],
  )
  const filteredGroups = useMemo(() => filterMaterialLibraryGroups(scopedGroups, catalogSearch), [scopedGroups, catalogSearch])
  const searching = Boolean(catalogSearch.trim())
  const categoryPaths = useMemo(
    () => new Map(categories.map((category) => [category.id, categoryIndex.path(category.id)])),
    [categories, categoryIndex],
  )
  const hiddenEmptyDefaultGroup = useMemo(() => {
    if (organizing) return null
    const candidate = orderedGroups.find((group) => group.name === '默认素材库' && (group.itemCount ?? 0) === 0)
    if (!candidate || candidate.id === hierarchyContext?.libraryId || candidate.id === newGroupParentId) return null
    return orderedGroups.some((group) => group.id !== candidate.id) ? candidate : null
  }, [hierarchyContext?.libraryId, newGroupParentId, orderedGroups, organizing])
  const outlineGroups = useMemo(
    () => (hiddenEmptyDefaultGroup ? groups.filter((group) => group.id !== hiddenEmptyDefaultGroup.id) : groups),
    [groups, hiddenEmptyDefaultGroup],
  )
  const libraryOutline = useMemo(() => materialLibraryOutlineIndex(outlineGroups, pinnedGroupIds, groupOrderIds, viewPreference.sort), [outlineGroups, pinnedGroupIds, groupOrderIds, viewPreference.sort])
  const newGroupParent = groups.find((group) => group.id === newGroupParentId)
  const missingGroupParent = newGroupParentId !== null && (!canContainMaterialGroups(newGroupParent) || !libraryOutline.hierarchy.isUsable(newGroupParentId))
  const groupCreationDisabled = busy || !statusOk || missingGroupParent
  const groupCreationCategoryId = newGroupParent ? libraryOutline.hierarchy.categoryIdOf(newGroupParent.id) ?? null : newGroupCategoryId
  const rememberedCategoryParentId = resolveMaterialCategoryParentPreference(rememberedCategoryParent, categories, categoryIndex)
  const effectiveNewCategoryParentId = newCategoryParentId !== null
    && categories.some((category) => category.id === newCategoryParentId)
    ? newCategoryParentId
    : null
  const allCategoryRows = useMemo(
    // 分类组件自行折叠桌面树；移动端逐层下钻必须保留全部节点。
    () => categoryIndex.visibleRows(new Set(categories.map((category) => category.id))),
    [categories, categoryIndex],
  )
  const movingCategoryParentCandidates = useMemo(
    () => movingCategoryId === null
      ? []
      : categories.filter((category) => !categoryIndex.hasDescendant(movingCategoryId, category.id)),
    [categories, categoryIndex, movingCategoryId],
  )
  const availableGroupIds = useMemo(() => new Set(orderedGroups.map((group) => group.id)), [orderedGroups])
  const validSelectedGroupIds = useMemo(
    () => new Set([...selectedGroupIds].filter((id) => availableGroupIds.has(id))),
    [availableGroupIds, selectedGroupIds],
  )
  const catalogGroups = useMemo(() => {
    // 浏览时藏起空的系统默认库，避免和已建库挤在一起；整理时必须露出来，否则选不中、删不掉。
    const withoutEmptyDefault = filteredGroups.filter((group) => group.name !== '默认素材库' || (group.itemCount ?? 0) > 0)
    return withoutEmptyDefault.length ? withoutEmptyDefault : filteredGroups
  }, [filteredGroups])
  const listedGroups = organizing ? filteredGroups : catalogGroups
  const visibleGroups = listedGroups.slice(0, visibleGroupCount)
  const hasMoreGroups = visibleGroupCount < listedGroups.length
  const libraryOrderDisabled = busy || !statusOk || renamingGroupId !== null || organizing
  const { nodes: groupNodes, rootRef: groupOrderRef, rowProps: groupRowProps, handleProps: groupHandleProps } = useMaterialLibraryReorder({
    visibleGroups, pinnedIds: pinnedGroupSet, preference: viewPreference,
    disabled: libraryOrderDisabled, onReorder: onReorderGroup,
  })
  const onboardingGroup = (selectedGroup && canStoreMaterialItems(selectedGroup) ? selectedGroup : null) ?? groups.find((group) => group.parentGroupId == null && canStoreMaterialItems(group)) ?? null
  const showOnboarding = !searching && !organizing && onboardingGroup !== null && libraryMaterialTotalCount === 0

  useLayoutEffect(() => {
    const page = pageRef.current
    const header = page?.querySelector<HTMLElement>('.workspace-page-header')
    if (!page || !header) return
    const layout = navigationLayout.current
    // 同宽度下保留总览头部的空间，按钮换行数变化不会推挤目录；尺寸改变后重新适配。
    const updateHeader = () => {
      const width = page.clientWidth
      if (materialLibraryScrollContainer(page) !== page) {
        header.style.minHeight = ''
        return
      }
      if (!hierarchyContext) {
        layout.width = width
        layout.headerHeight = header.getBoundingClientRect().height
      } else header.style.minHeight = width === layout.width ? `${layout.headerHeight}px` : ''
    }
    updateHeader()
    // 层级界面按需加载会重挂载目录，提交前恢复浏览位置，避免先归零再由焦点滚回。
    const outline = page.querySelector<HTMLElement>('.material-category-list')
    if (outline) outline.scrollTop = layout.outlineScroll
    const container = materialLibraryScrollContainer(page)
    restoreMaterialLibraryScroll(page, hierarchyContext
      ? { page: container === page ? layout.pageScroll : 0, list: 0 }
      : overviewScroll.current)
    const list = page.querySelector('.material-library-grid')
    const rememberScroll = (event: Event) => {
      if (event.target === container) layout.pageScroll = container.scrollTop
      // 总览等待懒模块时仍可滚动，保留最后阅读位置而不是点击瞬间的旧快照。
      if (!hierarchyContext && (event.target === container || event.target === list)) {
        overviewScroll.current.page = container.scrollTop
        overviewScroll.current.list = list?.scrollTop ?? 0
      }
    }
    container.addEventListener('scroll', rememberScroll, true)
    const resize = new ResizeObserver(updateHeader)
    resize.observe(page)
    // 分类操作增减会让页头换行；页面高度不变时也要记录最新目录起点。
    resize.observe(header)
    return () => { resize.disconnect(); container.removeEventListener('scroll', rememberScroll, true) }
  }, [hierarchyContext])

  // 焦点由 NativeDialog 恢复到实际入口，兼容总览、父库和空态按钮。
  function closeGroupCreation() {
    setCreatingGroup(false)
    setNewGroupName('')
    setNewGroupDescription('')
  }

  function startGroupCreation(categoryId = categoryIdForNewGroup(effectiveCategoryFilter), options?: MaterialGroupCreationOptions) {
    if (busy || !statusOk) return
    setNewGroupCategoryId(categoryId)
    setNewGroupParentId(options?.parentGroupId ?? null)
    setNewGroupContentMode(options?.contentMode ?? newMaterialLibraryMode())
    setNewGroupName('')
    setNewGroupDescription('')
    setCreatingGroup(true)
  }

  function closeCategoryCreation() {
    setCreatingCategory(false)
    setNewCategoryName('')
    window.requestAnimationFrame(() => createCategoryTriggerRef.current?.focus())
  }

  function resetBatchSelection() {
    setSelectedGroupIds(new Set())
    setCategoryAssignment('')
  }

  function showCategory(filter: MaterialCategoryFilter) {
    // 总览仍可操作时，新选择覆盖尚未提交的父库跳转；层级内选分类则继续留在管理页。
    if (!hierarchyContext) setHierarchyContext(null)
    setCategoryFilter(filter)
    setPagination({ key: `${filter}:${includeDescendants}:${viewPreference.sort}:${pageSize}`, count: pageSize })
    resetBatchSelection()
  }

  function changeViewPreference(preference: MaterialLibraryViewPreference) {
    setViewPreference(preference)
    // 切回曾加载更多的排序也从第一页开始，避免复用旧 pagination.key 恢复过量卡片。
    if (preference.sort !== viewPreference.sort) {
      setPagination({ key: `${effectiveCategoryFilter}:${includeDescendants}:${preference.sort}:${pageSize}`, count: pageSize })
    }
  }

  function changeCatalogSearch(value: string) {
    setCatalogSearch(value)
    setPagination({ key: paginationKey, count: pageSize })
    // 整理操作以当前搜索范围为准，避免提交刚被筛掉的选中素材库。
    if (organizing) resetBatchSelection()
  }

  function toggleOrganizing() {
    setRenamingGroupId(null)
    setRenamingCategoryId(null)
    setCategoryMenu(null)
    setMovingCategoryId(null)
    if (organizing) resetBatchSelection()
    setOrganizing((current) => !current)
  }

  async function createGroup(name: string) {
    if (!name || groupCreationDisabled) return false
    let categoryId = categories.some((category) => category.id === groupCreationCategoryId) ? groupCreationCategoryId : null
    let createdId: number | undefined
    const contentMode = newGroupContentMode
    if (!await onCreateGroup(name, categoryId, newGroupDescription.trim(), { contentMode, parentGroupId: newGroupParentId, onCreated: (group) => { createdId = group.id; categoryId = group.categoryId ?? null } })) return false
    setCatalogSearch('')
    showCategory(categoryId ?? 'unclassified')
    if (contentMode === 'modules' || hierarchyContext) {
      // 成功后定位新库或其父库，清除旧搜索；普通库和小库由创建动作打开内容弹窗。
      showHierarchy({ categoryFilter: categoryId ?? 'unclassified',
        ...(contentMode === 'modules' ? { libraryId: createdId } : newGroupParentId !== null ? { libraryId: newGroupParentId } : {}),
        // 创建与外部快捷入口各自计数，避免版本号相同导致旧父库状态被复用。
        creationVersion: (hierarchyContext?.creationVersion ?? 0) + 1,
      })
    }
    return true
  }

  async function createCategory(selectCategory: (filter: MaterialCategoryFilter) => void) {
    const name = newCategoryName.trim()
    if (!name || busy || !statusOk) return
    const parentId = effectiveNewCategoryParentId
    const categoryId = await onCreateCategory(name, parentId)
    if (categoryId === null) return
    writeMaterialCategoryParentPreference(dbConfig, parentId, categories, undefined, categoryIndex)
    setNewCategoryName('')
    setNewCategoryParentId(parentId)
    outlinePreference.revealCategory(parentId)
    setCatalogSearch('')
    selectCategory(categoryId)
    window.requestAnimationFrame(() => newCategoryNameRef.current?.focus())
  }

  function startCategoryCreation(parentId?: number | null, filter = effectiveCategoryFilter) {
    const selectedCategory = typeof filter === 'number'
      ? categories.find((category) => category.id === filter)
      : null
    let defaultParentId = rememberedCategoryParentId
    if (rememberedCategoryParent && defaultParentId === undefined) {
      removeMaterialCategoryParentPreference(dbConfig)
    } else if (rememberedCategoryParent && defaultParentId !== rememberedCategoryParent.parentId) {
      writeMaterialCategoryParentPreference(dbConfig, defaultParentId ?? null, categories, undefined, categoryIndex)
    }
    if (defaultParentId === undefined) defaultParentId = selectedCategory?.parentId ?? null
    setNewCategoryParentId(parentId === undefined ? defaultParentId : parentId)
    setCategoriesCollapsed(false)
    setCreatingCategory(true)
  }

  function toggleDescendants() {
    setIncludeDescendants(!includeDescendants)
    setPagination({ key: `${effectiveCategoryFilter}:${!includeDescendants}:${viewPreference.sort}:${pageSize}`, count: pageSize })
    resetBatchSelection()
  }

  function previewSidebarWidth(value: number) {
    outlinePreference.setSidebarWidth(clampMaterialCategorySidebarWidth(value))
  }

  function beginSidebarResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    sidebarResizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: sidebarWidth,
    }
  }

  function moveSidebarResize(event: ReactPointerEvent<HTMLDivElement>) {
    const resize = sidebarResizeRef.current
    if (!resize || resize.pointerId !== event.pointerId) return
    const direction = document.documentElement.dir === 'rtl' ? -1 : 1
    previewSidebarWidth(resize.startWidth + ((event.clientX - resize.startX) * direction))
  }

  function finishSidebarResize(event: ReactPointerEvent<HTMLDivElement>) {
    const resize = sidebarResizeRef.current
    if (!resize || resize.pointerId !== event.pointerId) return
    sidebarResizeRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  function resizeSidebarWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const direction = document.documentElement.dir === 'rtl' ? -1 : 1
    const value = event.key === 'Home'
      ? MATERIAL_CATEGORY_SIDEBAR_MIN_WIDTH
      : event.key === 'End'
        ? MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH
        : sidebarWidth + (event.key === 'ArrowRight' ? 12 * direction : -12 * direction)
    previewSidebarWidth(value)
  }

  async function saveCategoryOrder(action: () => Promise<boolean>) {
    if (categoryOrderDisabled || categoryWritePending.current) return
    // 在父级 busy 回传前同步锁定，避免连续点击用旧分类快照重复提交。
    categoryWritePending.current = true
    setSavingCategoryOrder(true)
    try {
      await action()
    } finally {
      categoryWritePending.current = false
      setSavingCategoryOrder(false)
    }
  }

  function reorderCategory(sourceId: number, targetId: number, position: 'before' | 'after') {
    const move = materialCategoryReorder(categories, sourceId, targetId, position, pinnedCategorySet, categoryIndex)
    if (move) return saveCategoryOrder(() => onMoveCategory(move.id, move.parentId, move.beforeCategoryId))
  }

  function moveCategoryBy(category: MaterialCategory, direction: -1 | 1) {
    const siblings = categoryOrderSiblings.get(category.id) ?? []
    const index = siblings.findIndex((entry) => entry.id === category.id)
    const target = siblings[index + direction]
    if (index >= 0 && target) return reorderCategory(category.id, target.id, direction < 0 ? 'before' : 'after')
  }

  async function handleCategoryAction(category: MaterialCategory, action: string) {
    if (!action || categoryOrderDisabled) return
    setCategoryMenu(null)
    if (action === 'pin') return saveCategoryOrder(() => onTogglePinCategory(category.id))
    if (action === 'child') return startCategoryCreation(category.id)
    if (action === 'up' || action === 'down') return moveCategoryBy(category, action === 'up' ? -1 : 1)
    if (action === 'rename') {
      setMovingCategoryId(null)
      setRenamingCategoryId(category.id)
      setRenameCategoryValue(category.name)
      return
    }
    if (action === 'move') {
      setRenamingCategoryId(null)
      setMovingCategoryId(category.id)
      return
    }
    if (action === 'delete') return onDeleteCategory(category)
    if (action.startsWith('parent:')) {
      const value = action.slice('parent:'.length)
      if (await onMoveCategory(category.id, value === 'root' ? null : Number(value), null)) setMovingCategoryId(null)
    }
  }

  async function runCategoryMenuAction(action: string) {
    if (!categoryMenu || !menuCategory || categoryOrderDisabled) return
    const trigger = categoryMenu.trigger
    const preservesRowFocus = ['pin', 'up', 'down'].includes(action)
    const focusTarget = preservesRowFocus ? trigger.closest<HTMLElement>('[role="treeitem"]') ?? trigger : trigger
    // 排序保存时让行持有焦点，避免按钮禁用后失焦；其它操作由 autoFocus 接管。
    focusTarget.focus({ preventScroll: true })
    await handleCategoryAction(menuCategory, action)
    if (preservesRowFocus) window.requestAnimationFrame(() => {
      if (trigger.isConnected && !trigger.disabled && [document.body, focusTarget].includes(document.activeElement as HTMLElement)) trigger.focus({ preventScroll: true })
    })
  }

  async function saveCategoryName() {
    const name = renameCategoryValue.trim()
    if (renamingCategoryId === null || !name || busy || !statusOk) return
    if (!await onRenameCategory(renamingCategoryId, name)) return
    setRenamingCategoryId(null)
    setRenameCategoryValue('')
  }

  async function saveGroupName() {
    const name = renameGroupValue.trim()
    if (renamingGroupId === null || !name) return
    if (!await onRenameGroup(renamingGroupId, name, renameGroupDescription.trim())) return
    setRenamingGroupId(null)
    setRenameGroupValue('')
    setRenameGroupDescription('')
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

  function openLibrary(group: MaterialGroup, event?: MouseEvent<HTMLButtonElement>, focusOutline = false) {
    if (busy || !statusOk) return
    if (group.contentMode === 'modules') showHierarchy({ categoryFilter: group.categoryId ?? 'unclassified', libraryId: group.id, focusOutline })
    else {
      if (!hierarchyContext) setHierarchyContext(null)
      void onOpenGroup(group.id, event)
    }
  }

  if (requestedLibrary && requestedLibrary.version !== handledLibraryRequest) {
    const requestedGroup = groups.find((group) => group.id === requestedLibrary.id && canContainMaterialGroups(group) && !group.archived)
    setHandledLibraryRequest(requestedLibrary.version)
    if (requestedGroup) setHierarchyContext({ categoryFilter: requestedGroup.categoryId ?? 'unclassified', libraryId: requestedGroup.id, requestVersion: requestedLibrary.version })
  }

  function renderOverview() {
    // 同一组操作在宽屏平铺、手机收进菜单，权限与禁用条件保持一致。
    function secondaryAction(run: () => void) {
      if (!compact) return { className: 'native-action-button', onClick: run }
      return {
        role: 'menuitem',
        onClick: () => {
          // 在弹窗记录返回焦点前，先回到不会随菜单卸载的入口。
          toolsMenu?.trigger.focus({ preventScroll: true })
          setToolsMenu(null)
          run()
        },
      }
    }
    const secondaryActions = <>
      {onRestoreArchivedGroup ? <NativeButton {...secondaryAction(() => setArchiveOpen(true))} disabled={!statusOk || busy}>
        <Archive size={16} /><span>已归档</span>
      </NativeButton> : null}
      <NativeButton {...secondaryAction(() => setGraphWorkbenchOpen(true))}>
        <Network size={16} /><span>关系图谱</span>
      </NativeButton>
      <NativeButton {...secondaryAction(onOpenBackgrounds)}>
        <ImagePlus size={16} /><span title={`${backgroundAssetTotalCount} 个背景`}>背景库</span>
      </NativeButton>
    </>
    const importLabel = runningImportCount ? `导入任务 · ${runningImportCount}` : '导入任务'
    const organizeLabel = organizing ? '退出整理' : '整理素材库'
    return <>
      <WorkspacePageOverview
        module="materials"
        title="素材库"
        actions={(
          <div className="material-library-header-actions" role="group" aria-label="素材库管理操作">
            <NativeButton
              className="native-action-button primary material-library-create-toggle"
              type="button"
              title="新建素材库"
              aria-expanded={creatingGroup}
              onClick={() => startGroupCreation()}
              disabled={!statusOk || busy}
            >
              <Plus size={16} />
              <span>新建素材库</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" aria-label="素材库与模块管理" disabled={!statusOk || busy} onClick={() => showHierarchy({ categoryFilter: effectiveCategoryFilter })}>
              <Layers size={16} /><span>{compact ? '层级' : '管理层级'}</span>
            </NativeButton>
            {!compact && secondaryActions}
            <NativeButton
              className={runningImportCount ? 'native-action-button import-tasks-pill active' : 'native-action-button import-tasks-pill'}
              type="button"
              aria-label={importLabel}
              data-import-tasks-trigger
              onClick={onOpenImportTasks}
            >
              <Upload size={16} />
              <span>{compact ? (runningImportCount ? `导入 ${runningImportCount}` : '导入') : importLabel}</span>
            </NativeButton>
            <NativeButton
              className={organizing ? 'native-action-button active' : 'native-action-button'}
              type="button"
              aria-label={organizeLabel}
              aria-pressed={organizing}
              onClick={toggleOrganizing}
              disabled={!groups.length || busy}
            >
              <Layers size={16} />
              <span>{compact ? (organizing ? '退出' : '整理') : organizeLabel}</span>
            </NativeButton>
            {compact && <>
              <NativeButton className="native-action-button" aria-label="更多素材库操作" aria-haspopup="menu" aria-expanded={Boolean(toolsMenu)}
                onPointerDown={toolsMenu ? event => event.stopPropagation() : undefined}
                onClick={(event) => {
                  const trigger = event.currentTarget
                  const rect = trigger.getBoundingClientRect()
                  setToolsMenu(toolsMenu ? null : { x: rect.left, y: rect.bottom, trigger })
                }}>
                <span>更多</span>
              </NativeButton>
              <NativeContextMenu label="更多素材库操作" open={Boolean(toolsMenu)} x={toolsMenu?.x ?? 0} y={toolsMenu?.y ?? 0} onClose={() => setToolsMenu(null)}>
                {secondaryActions}
              </NativeContextMenu>
            </>}
          </div>
        )}
      />
    </>
  }

  // 总览、大库和小库复用同一创建弹窗，避免页面内展开表单造成布局跳动。
  function renderGroupCreation() {
    return creatingGroup ? <MaterialLibraryCreateDialog
      name={newGroupName}
      onNameChange={setNewGroupName}
      onCreate={createGroup}
      onClose={closeGroupCreation}
      busy={busy}
      disabled={groupCreationDisabled}
      nameHint={newGroupParentId !== null ? '新库归入当前父库，目录随父库保持一致' : '名称和目录都可以稍后修改'}
      beforeName={(disabled) => <MaterialLibraryModeField value={newGroupContentMode} onChange={setNewGroupContentMode} disabled={disabled} remember />}
    >
      {(disabled) => <>
        {newGroupParentId !== null ? <label>
          <span>所属素材库</span>
          <NativeTextField aria-label="所属素材库" value={newGroupParent?.name ?? '素材库已不可用'} readOnly />
        </label> : null}
        {newGroupParentId === null ? <label>
          <span>所属分类</span>
          <NativeMenu
            aria-label="新素材库所属分类"
            value={categories.some((category) => category.id === groupCreationCategoryId) ? groupCreationCategoryId ?? '' : ''}
            onChange={(event) => setNewGroupCategoryId(event.target.value ? Number(event.target.value) : null)}
            disabled={disabled}
          >
            <option value="">未分类</option>
            {allCategoryRows.map(({ category }) => <option value={category.id} key={category.id}>{categoryPaths.get(category.id) ?? category.name}</option>)}
          </NativeMenu>
        </label> : null}
        <label className="workspace-description-field">
          <span>说明（可选）</span>
          <NativeTextArea className="native-text-area material-library-description-editor" value={newGroupDescription} onChange={(event) => setNewGroupDescription(event.target.value)} maxLength={2000} rows={3} disabled={disabled} />
        </label>
        {missingGroupParent ? <p className="helper-text" role="alert">所属素材库已不可用，请关闭后重新选择。</p> : null}
      </>}
    </MaterialLibraryCreateDialog> : null
  }

  function renderBrowser(
    content: ReactNode,
    filter = effectiveCategoryFilter,
    selectCategory = showCategory,
    libraryId: number | null = null,
    selectLibrary = (group: MaterialGroup) => openLibrary(group, undefined, true),
    disableLibraryOrder = libraryOrderDisabled,
  ) {
    const selectedKey = libraryId !== null ? `library:${libraryId}` : typeof filter === 'number' ? `category:${filter}` : filter === 'unclassified' ? filter : null
    // 定位父库时显露所在分类；折叠祖先会回到该分类，保持选中节点可见。
    const containsSelection = (id: number) => typeof filter === 'number'
      && (filter !== id || libraryId !== null) && categoryIndex.hasDescendant(id, filter)
    const selectedAncestors = new Set(libraryId === null ? [] : libraryOutline.hierarchy.ancestorIds(libraryId).map((id) => `library:${id}`))
    const isBranchExpanded = (key: string) => selectedAncestors.has(key) || (outlineBranches.get(key) ?? key === selectedKey)
    const unclassifiedContainsSelection = libraryId !== null && filter === 'unclassified'
    const unclassifiedExpanded = unclassifiedContainsSelection || isBranchExpanded('unclassified')
    return (
      <div
        className="material-library-browser"
        style={{ '--material-category-sidebar-width': `${sidebarWidth}px` } as CSSProperties}
      >
        <aside className="material-category-sidebar" aria-label="素材库大类">
          <div className="material-category-heading">
            {compact ? <NativeButton className="native-action-button" aria-expanded={!categoriesCollapsed}
              onClick={() => setCategoriesCollapsed(!categoriesCollapsed)}>
              {categoriesCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
              <span>大类</span>
            </NativeButton> : <strong>大类</strong>}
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
                  else startCategoryCreation(undefined, filter)
                }}
                disabled={!statusOk || busy}
              >
                {creatingCategory ? <X size={15} /> : <Plus size={15} />}
              </NativeButton>
            </span>
          </div>
          {creatingCategory ? (
            <div className="material-category-create">
              <span className="material-category-create-fields">
                <NativeTextField
                  ref={newCategoryNameRef}
                  value={newCategoryName}
                  onChange={(event) => setNewCategoryName(event.target.value)}
                  onKeyDown={(event) => {
                    // 确认中文候选时不提交或取消；229 覆盖 Safari 的组合输入事件。
                    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                    if (event.key === 'Enter') void createCategory(selectCategory)
                    if (event.key === 'Escape') closeCategoryCreation()
                  }}
                  aria-label="新素材库大类名称"
                  placeholder="分类名称"
                  disabled={!statusOk || busy}
                  autoFocus
                />
                <label className="material-category-parent-field">
                  <small>{rememberedCategoryParent && rememberedCategoryParentId === effectiveNewCategoryParentId ? '上次目录' : '保存目录'}</small>
                  <NativeMenu
                    value={effectiveNewCategoryParentId ?? 'root'}
                    onChange={(event) => setNewCategoryParentId(event.target.value === 'root' ? null : Number(event.target.value))}
                    aria-label="新分类保存目录"
                    title={`保存到：${effectiveNewCategoryParentId === null ? '根分类' : categoryPaths.get(effectiveNewCategoryParentId) ?? '根分类'}`}
                    disabled={!statusOk || busy}
                  >
                    <option value="root">根分类</option>
                    {categories.map((category) => (
                      <option value={category.id} key={category.id}>{categoryPaths.get(category.id)}</option>
                    ))}
                  </NativeMenu>
                </label>
              </span>
              <NativeButton
                className="native-icon-action primary compact"
                type="button"
                title="创建大类"
                onClick={() => void createCategory(selectCategory)}
                disabled={!newCategoryName.trim() || !statusOk || busy}
              >
                <Check size={16} />
              </NativeButton>
            </div>
          ) : null}
          <div className="material-category-list" hidden={compact && categoriesCollapsed} onScroll={(event) => { navigationLayout.current.outlineScroll = event.currentTarget.scrollTop }}>
            <nav className="material-category-scope-list" aria-label="素材范围">
              <CategoryButton
                active={filter === 'all'}
                count={orderedGroups.length - (hiddenEmptyDefaultGroup ? 1 : 0)}
                label="全部素材库"
                onClick={() => selectCategory('all')}
              />
            </nav>
            <CategoryOutline
              ariaLabel="分类与素材库"
              className="material-category-outline"
              mobileRootLabel="分类与素材库"
              selectedKey={selectedKey}
              focusSelectedOnMount={hierarchyContext?.focusOutline && libraryId === hierarchyContext.libraryId}
              reorderDisabled={categoryOrderDisabled}
              canReorder={(sourceKey, targetKey) => {
                if (sourceKey.startsWith('category:')) return targetKey.startsWith('category:')
                  && pinnedCategorySet.has(Number(sourceKey.slice('category:'.length))) === pinnedCategorySet.has(Number(targetKey.slice('category:'.length)))
                return sourceKey.startsWith('library:') && targetKey.startsWith('library:')
                  && pinnedGroupSet.has(Number(sourceKey.slice('library:'.length))) === pinnedGroupSet.has(Number(targetKey.slice('library:'.length)))
              }}
              onReorder={(sourceKey, targetKey, position) => {
                if (sourceKey.startsWith('library:')) void onReorderGroup(Number(sourceKey.slice('library:'.length)), Number(targetKey.slice('library:'.length)), position)
                else void reorderCategory(Number(sourceKey.slice('category:'.length)), Number(targetKey.slice('category:'.length)), position)
              }}
              nodes={materialLibraryOutlineNodes([{
                key: 'unclassified', parentKey: null, depth: 0, label: '未分类', expanded: unclassifiedExpanded,
                hasChildren: false, draggable: false, meta: libraryOutline.children.get('unclassified')?.length ?? 0,
              }, ...allCategoryRows.map(({ category, depth, hasChildren }) => {
                const managing = categoryMenu?.categoryId === category.id
                const moving = movingCategoryId === category.id
                const renaming = renamingCategoryId === category.id
                const pinned = pinnedCategorySet.has(category.id)
                return {
                  key: `category:${category.id}`,
                  parentKey: depth === 0 ? null : `category:${category.parentId}`,
                  depth,
                  expanded: !outlinePreference.collapsedCategoryIds.has(category.id) || containsSelection(category.id),
                  hasChildren,
                  label: category.name,
                  draggable: !renaming && !moving && !managing,
                  path: categoryPaths.get(category.id),
                  meta: <>{pinned ? <Pin size={12} aria-label="已置顶" /> : null}<span title={`${category.groupCount} 个素材库（包含子分类）`}>{category.groupCount}</span></>,
                  content: renaming ? (
                    <NativeTextField
                      className="native-inline-input"
                      value={renameCategoryValue}
                      onChange={(event) => setRenameCategoryValue(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation()
                        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                        if (event.key === 'Enter') void saveCategoryName()
                        if (event.key === 'Escape') setRenamingCategoryId(null)
                      }}
                      aria-label={`重命名大类 ${category.name}`}
                      disabled={categoryOrderDisabled}
                      autoFocus
                    />
                  ) : undefined,
                  actions: (
                    <span className="material-category-actions">
                      {!renaming && !moving ? (
                        <NativeButton
                          className={`native-icon-action compact quiet${pinned ? ' active' : ''}`}
                          type="button"
                          aria-pressed={pinned}
                          aria-label={`${pinned ? '取消置顶' : '置顶'}分类 ${category.name}`}
                          title={pinned ? '取消置顶' : '置顶到同级分类前列'}
                          onClick={() => void handleCategoryAction(category, 'pin')}
                          disabled={categoryOrderDisabled}
                        >
                          {pinned ? <PinOff size={14} /> : <Pin size={14} />}
                        </NativeButton>
                      ) : null}
                      {renaming ? (
                        <>
                          <NativeButton className="native-icon-action compact" type="button" title="保存大类名称" onClick={saveCategoryName} disabled={categoryOrderDisabled}>
                            <Check size={14} />
                          </NativeButton>
                          <NativeButton className="native-icon-action compact" type="button" title="取消" onClick={() => setRenamingCategoryId(null)} disabled={categoryOrderDisabled}>
                            <X size={14} />
                          </NativeButton>
                        </>
                      ) : moving ? (
                        <>
                          <NativeMenu
                            className="material-category-parent-action-menu"
                            value=""
                            onChange={(event) => void handleCategoryAction(category, event.target.value)}
                            aria-label={`移动分类 ${category.name} 到父分类`}
                            title="选择新的父分类"
                            disabled={categoryOrderDisabled}
                            autoFocus
                          >
                            <option value="">选择父分类</option>
                            <option value="parent:root" disabled={category.parentId == null}>根分类</option>
                            {movingCategoryParentCandidates.map((entry) => (
                              <option value={`parent:${entry.id}`} key={entry.id} disabled={category.parentId === entry.id}>{categoryPaths.get(entry.id)}</option>
                            ))}
                          </NativeMenu>
                          <NativeButton className="native-icon-action compact" type="button" title="取消移动" onClick={() => setMovingCategoryId(null)} disabled={categoryOrderDisabled}>
                            <X size={14} />
                          </NativeButton>
                        </>
                      ) : (
                        <NativeButton
                          className="native-icon-action compact"
                          type="button"
                          aria-label={`管理分类 ${category.name}`}
                          title="分类操作"
                          aria-haspopup="menu"
                          aria-expanded={managing}
                          onPointerDown={(event) => event.stopPropagation()}
                          onDragStart={(event) => { event.preventDefault(); event.stopPropagation() }}
                          onClick={(event) => {
                            const trigger = event.currentTarget
                            const bounds = trigger.getBoundingClientRect()
                            setCategoryMenu(managing ? null : { categoryId: category.id, x: bounds.left, y: bounds.bottom, trigger })
                          }}
                          disabled={categoryOrderDisabled}
                        >
                          <MoreHorizontal size={14} />
                        </NativeButton>
                      )}
                    </span>
                  ),
                }
              })], libraryOutline.children, isBranchExpanded, viewPreference.sort === 'manual' && !disableLibraryOrder)}
              onSelect={(key) => {
                if (key === 'unclassified') selectCategory(key)
                else if (key.startsWith('category:')) selectCategory(Number(key.slice('category:'.length)))
                else {
                  const group = libraryOutline.groupById.get(Number(key.slice('library:'.length)))
                  if (group) selectLibrary(group)
                }
              }}
              onToggle={(key) => {
                if (!key.startsWith('category:')) {
                  if (key === 'unclassified' && unclassifiedContainsSelection) selectCategory('unclassified')
                  const expanded = key === 'unclassified' ? unclassifiedExpanded : isBranchExpanded(key)
                  setOutlineBranches((previous) => new Map(previous).set(key, !expanded))
                  return
                }
                const category = categories.find((entry) => entry.id === Number(key.slice('category:'.length)))
                if (!category) return
                if (containsSelection(category.id)) {
                  selectCategory(category.id)
                  if (outlinePreference.collapsedCategoryIds.has(category.id)) return
                }
                outlinePreference.toggleCategory(category)
              }}
            />
          </div>
          <div
            className="material-category-resizer"
            role="separator"
            aria-label="调整分类栏宽度"
            aria-orientation="vertical"
            aria-valuemin={MATERIAL_CATEGORY_SIDEBAR_MIN_WIDTH}
            aria-valuemax={MATERIAL_CATEGORY_SIDEBAR_MAX_WIDTH}
            aria-valuenow={sidebarWidth}
            tabIndex={0}
            title="拖动调整分类栏宽度，双击恢复默认宽度"
            onDoubleClick={() => {
              previewSidebarWidth(MATERIAL_CATEGORY_SIDEBAR_DEFAULT_WIDTH)
              outlinePreference.setSidebarWidth(MATERIAL_CATEGORY_SIDEBAR_DEFAULT_WIDTH)
            }}
            onKeyDown={resizeSidebarWithKeyboard}
            onPointerCancel={finishSidebarResize}
            onPointerDown={beginSidebarResize}
            onPointerMove={moveSidebarResize}
            onPointerUp={finishSidebarResize}
          />
        </aside>
        {content}
        <NativeContextMenu
          label={menuCategory ? `${menuCategory.name} 分类操作` : '分类操作'}
          open={Boolean(categoryMenu && menuCategory)}
          x={categoryMenu?.x ?? 0} y={categoryMenu?.y ?? 0}
          onClose={() => {
            categoryMenu?.trigger.focus({ preventScroll: true })
            setCategoryMenu(null)
          }}
        >
          <NativeButton role="menuitem" disabled={categoryOrderDisabled} onClick={() => runCategoryMenuAction('child')}><Plus size={16} /><span>新建子分类</span></NativeButton>
          <NativeButton role="menuitem" disabled={categoryOrderDisabled} onClick={() => runCategoryMenuAction('pin')}><Pin size={16} /><span>{menuCategory && pinnedCategorySet.has(menuCategory.id) ? '取消置顶' : '置顶分类'}</span></NativeButton>
          <NativeButton role="menuitem" disabled={categoryOrderDisabled || menuCategorySiblings[0]?.id === menuCategory?.id} onClick={() => runCategoryMenuAction('up')}><ArrowUp size={16} /><span>上移</span></NativeButton>
          <NativeButton role="menuitem" disabled={categoryOrderDisabled || menuCategorySiblings.at(-1)?.id === menuCategory?.id} onClick={() => runCategoryMenuAction('down')}><ArrowDown size={16} /><span>下移</span></NativeButton>
          <NativeButton role="menuitem" disabled={categoryOrderDisabled} onClick={() => runCategoryMenuAction('rename')}><Pencil size={16} /><span>重命名</span></NativeButton>
          <NativeButton role="menuitem" disabled={categoryOrderDisabled} onClick={() => runCategoryMenuAction('move')}><FolderInput size={16} /><span>移动到父分类…</span></NativeButton>
          <NativeButton variant="danger" role="menuitem" disabled={categoryOrderDisabled} onClick={() => runCategoryMenuAction('delete')}><Trash2 size={16} /><span>删除分类</span></NativeButton>
        </NativeContextMenu>
      </div>
    )
  }

  // 复用路由已显示的 Suspense 边界，首次进入层级时保留完整总览，等待内容就绪再切换。
  if (hierarchyContext) return <section ref={pageRef} className="workspace-module-page material-library-page material-hierarchy-page" aria-label="素材库结构管理">
    <MaterialHierarchyWorkspace key={hierarchyContext.creationVersion !== undefined ? `created:${hierarchyContext.creationVersion}` : hierarchyContext.requestVersion ?? 'local'} groups={groups} categories={categories} categoryIndex={categoryIndex} initialCategoryFilter={hierarchyContext.categoryFilter} initialLibraryId={hierarchyContext.libraryId} onCurrentLibraryChange={onCurrentLibraryChange} initialBrowseScroll={hierarchyContext.initialBrowseScroll} renderBrowser={renderBrowser} onCategoryChange={showCategory} includeDescendants={includeDescendants} onToggleDescendants={toggleDescendants} busy={busy} statusOk={statusOk} pageSize={pageSize} selectedGroupId={selectedGroupId} pinnedGroupIds={pinnedGroupIds} groupOrderIds={groupOrderIds} onTogglePinGroup={onTogglePinGroup} onReorderGroup={onReorderGroup} viewPreference={viewPreference} onViewPreferenceChange={changeViewPreference} onClose={() => showHierarchy(null)} onRequestCreateGroup={startGroupCreation} onMoveGroup={onMoveGroup} onChangeGroupMode={onChangeGroupMode} onOpenGroup={onOpenGroup} onRenameGroup={onRenameGroup} onDeleteGroup={onDeleteGroup} onCopyGroup={onCopyGroup} onArchiveGroup={onArchiveGroup} />
    {renderGroupCreation()}
  </section>

  return (
    <section ref={pageRef} className="workspace-module-page material-library-page">
      {renderOverview()}
      {renderGroupCreation()}
      {renderBrowser(

        <div className={showOnboarding ? 'material-library-catalog onboarding-visible' : 'material-library-catalog'}>
          {typeof effectiveCategoryFilter === 'number' ? (
            <MaterialLibraryCatalogScope label="当前分类" path={categoryPaths.get(effectiveCategoryFilter) ?? '未分类'}>
              <NativeButton
                className={includeDescendants ? 'native-action-button active' : 'native-action-button'}
                type="button"
                aria-pressed={includeDescendants}
                onClick={toggleDescendants}
              >
                {includeDescendants ? '包含子分类' : '仅当前分类'}
              </NativeButton>
            </MaterialLibraryCatalogScope>
          ) : effectiveCategoryFilter === 'unclassified' ? <MaterialLibraryCatalogScope label="当前分类" path="未分类" /> : null}
          <MaterialLibraryViewControls preference={viewPreference} onChange={changeViewPreference} search={{ value: catalogSearch, onChange: changeCatalogSearch, resultCount: listedGroups.length }} />
          {organizing ? (
            <div className="material-library-batch-bar" role="group" aria-label="批量整理素材库">
              <strong>已选 {validSelectedGroupIds.size} 个</strong>
              <NativeButton className="native-action-button" type="button" aria-label="全选当前" title="选择当前筛选中的全部素材库" onClick={() => setSelectedGroupIds(new Set(filteredGroups.map((group) => group.id)))} disabled={!filteredGroups.length || busy}>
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
                {categories.map((category) => <option value={category.id} key={category.id}>{categoryPaths.get(category.id)}</option>)}
              </NativeMenu>
              <NativeButton className="native-action-button primary" type="button" onClick={assignSelectedGroups} disabled={!validSelectedGroupIds.size || !categoryAssignment || busy}>
                <Layers size={16} />
                <span>完成归类</span>
              </NativeButton>
            </div>
          ) : null}

          <div className="material-library-grid" data-view={viewPreference.view} role="group" aria-label="素材库列表" ref={groupOrderRef}>
            {viewPreference.view === 'list' && listedGroups.length ? <MaterialLibraryListHeading preference={viewPreference} onChange={changeViewPreference} /> : null}
            {listedGroups.length ? visibleGroups.map((group, index) => {
              const node = groupNodes[index]
              const pinned = pinnedGroupSet.has(group.id)
              const active = group.id === selectedGroupId
              const selected = validSelectedGroupIds.has(group.id)
              const categoryName = group.categoryId == null ? '未分类' : categoryPaths.get(group.categoryId) ?? '未分类'
              return (
                <article
                  className={['material-library-card', active ? 'active' : '', selected ? 'selected' : ''].filter(Boolean).join(' ')}
                  data-material-group-id={group.id}
                  data-pinned={pinned || undefined}
                  {...groupRowProps(node)}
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
                            if (busy || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat) return
                            if (event.key === 'Enter') void saveGroupName()
                            if (event.key === 'Escape') setRenamingGroupId(null)
                          }}
                          aria-label={`重命名素材库 ${group.name}`}
                          disabled={busy}
                          autoFocus
                        />
                        <NativeTextArea aria-label={`素材库说明 ${group.name}`} value={renameGroupDescription} onChange={(event) => setRenameGroupDescription(event.target.value)} maxLength={2000} rows={2} disabled={busy} />
                        <small title={categoryName}>{materialLibraryCountLabel(group, true)}</small>
                      </span>
                    </div>
                  ) : organizing ? (
                    <MaterialLibraryCardButton
                      className="selecting"
                      group={group}
                      active={active}
                      locationLabel={categoryName}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedGroupIds((current) => toggleMaterialGroupSelection(current, group.id))}
                      disabled={!statusOk || busy}
                    />
                  ) : (
                    <MaterialLibraryCardButton group={group} active={active} locationLabel={categoryName} data-reorder-surface type="button" onClick={(event) => openLibrary(group, event)} disabled={!statusOk || busy} />
                  )}
                  {viewPreference.view === 'list' ? <MaterialLibraryRowMetadata group={group} /> : null}
                  {renamingGroupId !== group.id && !organizing ? (
                    <MaterialLibraryCardActions group={group} pinned={pinned} disabled={busy || !statusOk} onTogglePin={onTogglePinGroup} onOpenMenu={(event) => {
                      const bounds = event.currentTarget.getBoundingClientRect()
                      setContextMenu({ group, x: bounds.left, y: bounds.bottom })
                    }}>
                      {viewPreference.sort === 'manual' ? <ReorderHandle label={`素材库 ${group.name}`} {...groupHandleProps(node)} /> : null}
                    </MaterialLibraryCardActions>
                  ) : null}
                  {organizing || renamingGroupId === group.id ? (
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
                              setRenameGroupDescription(group.description ?? '')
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
                style={{ gridColumn: '1 / -1' }}
                icon={<WorkspaceIcon module="materials" size="empty" />}
                title={searching ? '没有匹配的素材库' : groups.length ? '当前大类还没有素材库' : statusOk ? '还没有素材库' : '素材库暂时无法载入'}
                description={searching ? '试试其他名称或说明，或清除搜索查看完整列表。' : groups.length
                  ? '在当前大类新建素材库，或进入整理模式归入已有素材库。'
                  : statusOk
                    ? '先创建一个素材库，再导入文本、图片或文档素材。'
                    : '连接恢复后可新建素材库，或尝试载入示例数据。'}
                action={searching ? undefined : groups.length ? <NativeButton className="native-action-button primary" type="button" onClick={() => startGroupCreation()} disabled={busy || !statusOk}>在当前大类新建素材库</NativeButton> : (
                  <div className="empty-guide-actions">
                    <NativeButton className="native-action-button primary" type="button" onClick={() => startGroupCreation()} disabled={busy || !statusOk}>
                      <Plus size={16} />
                      <span>创建第一个素材库</span>
                    </NativeButton>
                    <NativeButton className="native-action-button" type="button" onClick={onCreateStarterData} disabled={busy}>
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
              if (group) openLibrary(group)
            }}>打开素材库</NativeButton>
            <NativeButton role="menuitem" type="button" disabled={busy} onClick={() => {
              const group = contextMenu?.group
              setContextMenu(null)
              if (!group) return
              setRenamingGroupId(group.id)
              setRenameGroupValue(group.name)
              setRenameGroupDescription(group.description ?? '')
            }}>重命名</NativeButton>
            <NativeButton role="menuitem" type="button" disabled={!statusOk || busy} onClick={() => {
              const group = contextMenu?.group
              setContextMenu(null)
              if (group) void onTogglePinGroup(group.id)
            }}>{contextMenu && pinnedGroupIds.includes(contextMenu.group.id) ? '取消置顶' : '置顶素材库'}</NativeButton>
            <NativeButton role="menuitem" type="button" disabled={busy} onClick={() => { setModeGroup(contextMenu?.group ?? null); setContextMenu(null) }}>素材库形式</NativeButton>
            {onCopyGroup ? <NativeButton role="menuitem" type="button" disabled={busy} onClick={() => { const group = contextMenu?.group; setContextMenu(null); if (group) void onCopyGroup(group) }}>复制素材库</NativeButton> : null}
            {onArchiveGroup ? <NativeButton role="menuitem" type="button" disabled={busy} onClick={() => { const group = contextMenu?.group; setContextMenu(null); if (group) void onArchiveGroup(group) }}>归档素材库</NativeButton> : null}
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
                count: Math.min(listedGroups.length, visibleGroupCount + pageSize),
              })}
            >
              继续显示 {Math.min(pageSize, listedGroups.length - visibleGroupCount)} 个素材库
            </NativeButton>
          ) : null}
        </div>
      )}
      {modeGroup ? <MaterialLibraryModeDialog group={modeGroup} onChange={onChangeGroupMode} onClose={() => setModeGroup(null)} disabled={busy} /> : null}
      {archiveOpen && onRestoreArchivedGroup ? <DeferredDialog load={loadMaterialArchiveDialog} label="已归档素材库" onClose={() => setArchiveOpen(false)}
        componentProps={{ busy, onClose: () => setArchiveOpen(false), onRestore: onRestoreArchivedGroup }} /> : null}
      {graphWorkbenchOpen ? (
        <DeferredDialog load={loadMaterialGraphWorkbench} label="图谱工作台" onClose={() => setGraphWorkbenchOpen(false)}
          componentProps={{ groups, initialGroupId: selectedGroupId, onClose: () => setGraphWorkbenchOpen(false) }} />
      ) : null}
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