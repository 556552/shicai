import { ChevronRight, Layers, Pin, Settings } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import '../styles/apple-category-outline.css'
import '../styles/apple-generator-source.css'
import '../styles/apple-generator-home.css'
import '../styles/apple-material-category-tree.css'
import '../styles/apple-material-library-view.css'
import { WorkspacePageHeader } from './workspaceIdentity'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import { DeferredComponent } from '../ui/DeferredComponent'
import closeAsset from '../assets/generator/close.svg'
import type { ResultDisplayMode } from '../displayEngine'
import type { ResultDensity } from '../resultTypes'
import { ResultDisplayModeToggle, ResultDensityToggle } from '../resultView'
import { BufferedSearchField, BufferedTextField, CategoryOutline, DialogPortal, NativeButton, NativeCheckbox, NativeDialog, NativeEmptyState, NativeMenu, NativeSegmentedControl } from '../ui/native'
import {
  DisplayConfigInspectorPanel,
  type DisplayConfigInspectorPanelProps,
} from './moduleInspectors'
import type { DbConfig, MaterialCategory, MaterialGroup } from './appSupport'
import { MAX_ARRAY_LENGTH } from '../../shared/commandSchemaUtils.mjs'
import { GenerationNodeSourceBrowser } from './GenerationNodeSourceBrowser'
import { initialGenerationNodeSelection, generationNodeSelectionLabel } from './generationNodeSelection'
import { MATERIAL_LIBRARY_PAGE_SIZE } from './appStateHelpers'
import { generationSourceGroupIds, type GenerationSourceScope } from './generationSource'
import type { MaterialNodeDrawRequest } from './materialHierarchyTypes'
import { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, isMaterialGroupUsable, materialHierarchyAvailable, materialHierarchyLibraries, materialHierarchyModules, materialHierarchySourceCandidates } from '../../shared/materialHierarchy.mjs'
import { GeneratorSettingsPanel } from './GeneratorSettingsPanel'
import { createMaterialCategoryIndex, type MaterialCategoryIndex } from '../materialLibraryCategories'
import { performSensoryFeedback } from './sensoryFeedback'
import { useMaterialCategoryOutlinePreference } from './useMaterialCategoryOutlinePreference'
import { materialGroupHierarchyRows, orderMaterialGroups } from './materialGroupOrdering'
import { MaterialLibraryCardButton } from './MaterialLibraryCard'
import { MaterialLibraryCatalogScope, MaterialLibraryListHeading, MaterialLibraryRowMetadata, MaterialLibraryViewControls } from './MaterialLibraryViewControls'
import { materialLibraryOutlineIndex, materialLibraryOutlineNodes } from './materialLibraryOutline'
import { sortMaterialLibraryGroups, type MaterialLibraryViewPreference } from './materialLibraryView'
import { SmartViewSourcePanel } from './smartViewEditor'
import type { SmartView, SmartViewDraft, SmartViewPreview } from './smartViews'
import type { TemporaryMaterial } from './simpleGeneration'
import type { TemporaryMaterialSaveState } from './temporaryMaterialSave'
import {
  GenerationBasicsPanel,
  GenerationOptionsPanel,
  GenerationPresetPanel,
  GenerationSettingsLayers,
  MixedGroupsPanel,
  RandomFairnessAnalysisPanel,
  RandomPoolStatusPanel,
  RandomRulePanel,
  RandomSimulationPanel,
  RandomStatsPanel,
  type GenerationBasicsPanelProps,
  type GenerationOptionsPanelProps,
  type GenerationPresetPanelProps,
  type MixedGroupsPanelProps,
  type RandomFairnessAnalysisPanelProps,
  type RandomPoolStatusPanelProps,
  type RandomRulePanelProps,
  type RandomSimulationPanelProps,
  type RandomStatsPanelProps,
} from './randomPanels'
const GenerationItemScopeDialog = lazy(() => import('./GenerationItemScopeDialog').then((module) => ({ default: module.GenerationItemScopeDialog })))
const loadReliableRandom = (retry: boolean) => retry
  ? import('./ReliableRandomPanel?retry').then((module) => module.ReliableRandomPanel)
  : import('./ReliableRandomPanel').then((module) => module.ReliableRandomPanel)
const loadSimpleGeneration = (retry: boolean) => retry
  ? import('./SimpleGenerationPanel?retry').then((module) => module.SimpleGenerationPanel)
  : import('./SimpleGenerationPanel').then((module) => module.SimpleGenerationPanel)

export type GeneratorWorkspaceOverviewProps = {
  active?: boolean
  temporary?: { save?: TemporaryMaterialSaveState; items: TemporaryMaterial[] | null; onApply: (items: TemporaryMaterial[]) => void; onClear: () => void }
  busy: boolean
  categories: MaterialCategory[]
  dbConfig: DbConfig
  description: string
  disabled: boolean
  groups: MaterialGroup[]
  pinnedCategoryIds: number[]
  pinnedGroupIds: number[]
  groupOrderIds: number[]
  options: GenerationOptionsPanelProps
  scope: GenerationSourceScope | null
  hierarchySource?: MaterialNodeDrawRequest['source'] | null
  onHierarchySourceChange?: (source: MaterialNodeDrawRequest['source']) => unknown
  selectedGroupId?: number | null
  statusOk: boolean
  smartViews: SmartView[]
  basics: GenerationBasicsPanelProps
  onDeleteSmartView: (id: number) => Promise<void>
  onGenerate: () => void
  onImportDocument?: () => void
  onLibrarySaved?: () => void | Promise<unknown>
  onOpenRules?: () => void
  onPreviewSmartView: (draft: SmartViewDraft) => Promise<SmartViewPreview>
  onSaveSmartView: (draft: SmartViewDraft) => Promise<SmartView>
  onScopeChange: (scope: GenerationSourceScope) => boolean | void | Promise<boolean | void>
}

/** Presents one coherent source model for a library, a whole category, or a custom mix. */
/* 中文注释：数量/格式/是否重复放在工作台，避免只藏在默认关闭的检查器里。 */
export function GeneratorWorkspaceOverview({
  active = true,
  temporary,
  basics,
  busy,
  categories,
  dbConfig,
  description,
  disabled,
  groups,
  pinnedCategoryIds,
  pinnedGroupIds,
  groupOrderIds,
  options,
  scope,
  hierarchySource,
  onHierarchySourceChange,
  selectedGroupId = null,
  statusOk,
  smartViews,
  onDeleteSmartView,
  onGenerate,
  onImportDocument,
  onLibrarySaved,
  onOpenRules,
  onPreviewSmartView,
  onSaveSmartView,
  onScopeChange,
}: GeneratorWorkspaceOverviewProps) {
  const [itemScopeOpen, setItemScopeOpen] = useState(false)
  return (
    <>
      <WorkspacePageHeader
        module="generator"
        className="generator-home-heading"
        title="随机生成"
        description="把积累的素材，变成下一次灵感。"
        actions={onImportDocument ? (
          <NativeButton className="native-action-button generator-home-import" onClick={onImportDocument} disabled={!statusOk || busy}>
            导入资料
          </NativeButton>
        ) : null}
      />
      {/* 常用设置复用领域面板；高级规则继续交给检查器，避免产生两份配置状态。 */}
      <GeneratorSettingsPanel disabled={disabled} busy={busy} onGenerate={onGenerate} onOpenRules={onOpenRules} source={<>
          <span className="generator-home-field-label">生成范围</span>
          <GeneratorSourcePicker
            active={active}
            temporary={temporary}
            onLibrarySaved={onLibrarySaved}
            categories={categories}
            dbConfig={dbConfig}
            disabled={!statusOk || busy}
            groups={groups}
            pinnedCategoryIds={pinnedCategoryIds}
            pinnedGroupIds={pinnedGroupIds}
            groupOrderIds={groupOrderIds}
            scope={scope}
            hierarchySource={hierarchySource}
            onHierarchySourceChange={onHierarchySourceChange}
            selectedGroupId={selectedGroupId}
            smartViews={smartViews}
            onDeleteSmartView={onDeleteSmartView}
            onPreviewSmartView={onPreviewSmartView}
            onSaveSmartView={onSaveSmartView}
            onChange={onScopeChange}
          />
          {temporary?.items ? <NativeButton onClick={temporary.onClear}>清空临时素材</NativeButton> : !hierarchySource ? <>
            <NativeButton disabled={!statusOk || busy || !scope} onClick={() => setItemScopeOpen(true)}>
              {scope?.itemSelection?.mode === 'selected' ? `仅指定 ${scope.itemSelection.itemIds.length} 条素材` : '素材范围：全部可用素材'}
            </NativeButton>
            {scope?.kind === 'group' && canContainMaterialGroups(groups.find((group) => group.id === scope.groupId)) ? <NativeSegmentedControl label="素材生成方式"
              value={scope.version === 2 ? scope.contentScope ?? 'self' : scope.includeModules ? 'children' : 'self'}
              options={[{ value: 'self', label: '本库素材', disabled: !canStoreMaterialItems(groups.find((group) => group.id === scope.groupId)) }, { value: 'subtree', label: '本库及全部子库' },
                ...(scope.version !== 2 && scope.includeModules ? [{ value: 'children', label: '本库及直属子库（原范围）' }] : []),
                ...(onHierarchySourceChange ? [{ value: 'hierarchical', label: '逐层生成' }] : [])].map((option) => ({ ...option, disabled: !statusOk || busy || 'disabled' in option && option.disabled }))}
              onChange={(value) => { if (value === 'hierarchical') void onHierarchySourceChange?.({ kind: 'library', groupId: scope.groupId });
                else if (value !== 'children') void onScopeChange({ ...scope, version: 2, contentScope: value === 'subtree' ? 'subtree' : 'self', itemSelection: { mode: 'all' } }) }} /> : null}
            {scope?.kind === 'category' ? <NativeCheckbox label="包含模块内素材" checked={scope.includeModules === true} disabled={!statusOk || busy} onChange={() => { void onScopeChange({ ...scope, includeModules: !scope.includeModules, itemSelection: { mode: 'all' } }) }} /> : null}
            {itemScopeOpen && scope ? <Suspense fallback={<span className="native-loading-status" role="status">正在打开素材选择…</span>}><GenerationItemScopeDialog scope={scope} groups={groups} categories={categories} onApply={onScopeChange} onClose={() => setItemScopeOpen(false)} /></Suspense> : null}
          </> : null}
          <small>{temporary?.items ? `${temporary.items.length} 条临时素材 · 生成记录不保存` : description}</small>
        </>} controls={<>
          <GenerationBasicsPanel {...basics} />
          <GenerationOptionsPanel {...options} />
        </>} hint={temporary?.items ? <>临时生成不保存历史，离开生成模块后清空。</> : <>切换模块会保留本次结果。<br />重新打开应用时，显示上次生成历史。</>} />
      {onOpenRules ? (
        <NativeButton className="native-action-button generator-home-mobile-rules" onClick={onOpenRules}>更多规则</NativeButton>
      ) : null}
    </>
  )
}

type SourceMode = 'group' | 'smartView' | 'simple'
type CategoryKey = `category:${number}` | 'unclassified'
type LibraryScopeDraft = Exclude<GenerationSourceScope, { kind: 'smartView' }>
type SmartScopeDraft = Extract<GenerationSourceScope, { kind: 'smartView' }>
type CategoryNodeDraft = Extract<MaterialNodeDrawRequest['source'], { kind: 'category' }>
type LibraryNodeDraft = Extract<MaterialNodeDrawRequest['source'], { kind: 'library' }>
const INITIAL_SOURCE_LIBRARY_COUNT = MATERIAL_LIBRARY_PAGE_SIZE * 2

export function GeneratorSourcePicker({
  active = true,
  temporary,
  categories,
  dbConfig,
  disabled,
  groups: sourceGroups,
  pinnedCategoryIds,
  pinnedGroupIds,
  groupOrderIds,
  scope,
  hierarchySource,
  onHierarchySourceChange,
  selectedGroupId,
  smartViews,
  onDeleteSmartView,
  onPreviewSmartView,
  onSaveSmartView,
  onChange,
  onCloseCategoryDialog,
  onLibrarySaved,
}: {
  active?: boolean
  temporary?: GeneratorWorkspaceOverviewProps['temporary']
  categories: MaterialCategory[]
  dbConfig: DbConfig
  disabled: boolean
  groups: MaterialGroup[]
  pinnedCategoryIds: number[]
  pinnedGroupIds: number[]
  groupOrderIds: number[]
  scope: GenerationSourceScope | null
  hierarchySource?: MaterialNodeDrawRequest['source'] | null
  onHierarchySourceChange?: (source: MaterialNodeDrawRequest['source']) => unknown
  selectedGroupId?: number | null
  smartViews: SmartView[]
  onDeleteSmartView: (id: number) => Promise<void>
  onPreviewSmartView: (draft: SmartViewDraft) => Promise<SmartViewPreview>
  onSaveSmartView: (draft: SmartViewDraft) => Promise<SmartView>
  onChange: (scope: GenerationSourceScope) => boolean | void | Promise<boolean | void>
  onCloseCategoryDialog?: () => void
  onLibrarySaved?: () => void | Promise<unknown>
}) {
  // 与素材库工作台共用置顶及手动排序，切换生成入口时不改变用户整理后的顺序。
  const groups = useMemo(() => orderMaterialGroups(sourceGroups, pinnedGroupIds, groupOrderIds), [sourceGroups, pinnedGroupIds, groupOrderIds])
  const pinnedCategorySet = useMemo(() => new Set(pinnedCategoryIds), [pinnedCategoryIds])
  const pinnedGroupSet = useMemo(() => new Set(pinnedGroupIds), [pinnedGroupIds])
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const openedFromNavigation = Boolean(onCloseCategoryDialog)
  const [open, setOpen] = useState(openedFromNavigation)
  const [simpleVisited, setSimpleVisited] = useState(Boolean(openedFromNavigation && (temporary?.items || temporary?.save?.session || temporary?.save?.positionCreation)))
  const [temporaryDraft, setTemporaryDraft] = useState<TemporaryMaterial[]>(() => temporary?.items ?? [])
  const [temporaryBusy, setTemporaryBusy] = useState(false)
  // Activity 隐藏模块会保留状态；离开生成界面应同时关闭弹窗并清除临时池。
  if (!active && open) { setOpen(false); setSimpleVisited(false); setTemporaryDraft([]) }
  const [query, setQuery] = useState('')
  const [pinnedOnly, setPinnedOnly] = useState(false)
  const [hideEmpty, setHideEmpty] = useState(true)
  const [applying, setApplying] = useState(false)
  const [applyFailed, setApplyFailed] = useState(false)
  const applyingRef = useRef(false)
  const groupListRef = useRef<HTMLDivElement>(null)
  const catalogSearchRef = useRef<HTMLInputElement>(null)
  const hideEmptyRef = useRef<HTMLInputElement>(null)
  const initialAdvanced = !hierarchySource && (scope?.kind === 'category' || scope?.kind === 'custom')
  const initialCategoryDraft = hierarchySource?.kind === 'category' ? hierarchySource : null
  const initialCatalogCategory = initialCategoryDraft ? categoryKeyForScope(initialCategoryDraft, groups) : 'all'
  const [advanced, setAdvanced] = useState(initialAdvanced)
  const [nodeSelection, setNodeSelection] = useState(() => initialGenerationNodeSelection(hierarchySource, scope, groups))
  const [catalogCategory, setCatalogCategory] = useState<CategoryKey | 'all'>(initialCatalogCategory)
  const [catalogCategoryDraft, setCatalogCategoryDraft] = useState<CategoryNodeDraft | null>(initialCategoryDraft)
  const [catalogGroupId, setCatalogGroupId] = useState<number | null>(null)
  const [catalogBranches, setCatalogBranches] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const [libraryView, setLibraryView] = useState<MaterialLibraryViewPreference>({ view: 'grid', sort: 'manual' })
  const [catalogPagination, setCatalogPagination] = useState<{ key: string; count: number } | null>(null)
  const initialLibraryDraft = (): LibraryScopeDraft | null => scope && scope.kind !== 'smartView' && (!hierarchySource || scope.kind === 'group')
    ? scope : fallbackScope(groups)
  const [draft, setDraft] = useState(initialLibraryDraft)
  const [categoryKey, setCategoryKey] = useState<CategoryKey>(() => categoryKeyForScope(scope ?? hierarchySource ?? null, groups))
  // 页签可独立浏览，只有当前页签的草稿参与确认。
  const initialSmartDraft = (): SmartScopeDraft | null => scope?.kind === 'smartView' ? scope : smartViews[0] ? { kind: 'smartView', smartViewId: smartViews[0].id } : null
  const [mode, setMode] = useState<SourceMode>(temporary?.items || temporary?.save?.session || temporary?.save?.positionCreation ? 'simple' : 'group')
  const [libraryDraft, setLibraryDraft] = useState<LibraryNodeDraft | null>(() => hierarchySource?.kind === 'library' ? hierarchySource : null)
  const [smartDraft, setSmartDraft] = useState<SmartScopeDraft | null>(initialSmartDraft)
  const [smartEditing, setSmartEditing] = useState(false)
  const nodeBrowse = mode === 'group' && !advanced && Boolean(onHierarchySourceChange)
  const nodeDraft = mode === 'group' ? libraryDraft : null
  const multiSelect = !nodeDraft && draft?.kind === 'custom'
  const smartView = mode === 'smartView' ? smartViews.find((view) => view.id === smartDraft?.smartViewId) : undefined
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories, pinnedCategorySet), [categories, pinnedCategorySet])
  const outlinePreference = useMaterialCategoryOutlinePreference(dbConfig, 'generator', categories, categoryIndex)
  const catalogVisible = mode === 'group'
  const catalogOpen = open && catalogVisible && !nodeBrowse
  const outlineChildren = useMemo(() => catalogOpen && !advanced ? materialLibraryOutlineIndex(sourceGroups, pinnedGroupIds, groupOrderIds, libraryView.sort).children : null, [catalogOpen, advanced, sourceGroups, pinnedGroupIds, groupOrderIds, libraryView.sort])
  const groupTree = useMemo(() => createMaterialGroupIndex(sourceGroups), [sourceGroups])
  const groupById = groupTree.byId
  const groupAvailable = useCallback((group: MaterialGroup) => groupTree.isUsable(group.id) && materialHierarchyAvailable(group), [groupTree])
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const allCategoryRows = useMemo(
    // 分类组件自行折叠桌面树；移动端逐层下钻必须保留全部节点。
    () => catalogOpen ? categoryIndex.visibleRows(new Set(categories.map((category) => category.id))) : [],
    [catalogOpen, categories, categoryIndex],
  )
  const browseCategory = advanced ? categoryKey : catalogCategory
  const browseGroup = catalogOpen && !advanced && catalogGroupId !== null ? groupById.get(catalogGroupId) : undefined
  const browseKey = browseGroup ? `library:${browseGroup.id}` : browseCategory
  const browseCategoryId = browseCategory === 'all' ? null : categoryIdFromKey(browseCategory)
  const browseCategoryIds = useMemo(() => !catalogOpen || browseCategoryId === null ? null : categoryIndex.descendantIds(browseCategoryId), [catalogOpen, browseCategoryId, categoryIndex])
  // 组合抽取的是库内素材；模块式父库保留在目录树供浏览，卡片只显示可选的内容库。
  const showContainers = !multiSelect && (Boolean(onHierarchySourceChange) && (!advanced || nodeDraft !== null) || draft?.kind === 'group' && draft.version === 2 && draft.contentScope === 'subtree')
  const matchingGroups = useMemo(() => !catalogOpen ? [] : groups.filter((group) => {
    if (!groupTree.isUsable(group.id)) return false
    if (group.contentMode === 'modules' && !showContainers) return false
    if (pinnedOnly && !pinnedGroupSet.has(group.id)) return false
    if (browseGroup) {
      if (group.id !== browseGroup.id && group.parentGroupId !== browseGroup.id) return false
    } else if (!advanced && browseCategory !== 'all' && !groupMatchesCategory(group, browseCategory, browseCategoryIds)) return false
    if (normalizedQuery) {
      const categoryName = group.categoryId == null ? '未分类' : categoryIndex.path(group.categoryId)
      return `${group.name} ${group.description ?? ''} ${groupTree.ancestorIds(group.id).map((id) => groupById.get(id)?.name).join(' ')} ${categoryName}`.toLocaleLowerCase().includes(normalizedQuery)
    }
    return !advanced || groupMatchesCategory(group, categoryKey, browseCategoryIds)
  }), [catalogOpen, groups, groupById, showContainers, pinnedOnly, pinnedGroupSet, browseGroup, advanced, browseCategory, browseCategoryIds, normalizedQuery, categoryIndex, categoryKey, groupTree])
  const visibleGroups = useMemo(() => hideEmpty ? matchingGroups.filter(materialHierarchyAvailable) : matchingGroups, [hideEmpty, matchingGroups])
  const emptyGroupsHidden = hideEmpty && matchingGroups.length > 0 && !visibleGroups.length
  const draftGroupIds = useMemo(() => new Set(catalogOpen && draft?.kind === 'custom' ? draft.groupIds : []), [catalogOpen, draft])
  // 素材计数和确认沿用生成候选的层级规则，失效或不可用的库不会计入范围。
  const selectedGroups = useMemo(() => {
    if (!catalogOpen || !draft) return []
    const ids = new Set(generationSourceGroupIds(draft, groups, categories, {}, new Set()))
    return groups.filter((group) => ids.has(group.id) && groupAvailable(group))
  }, [catalogOpen, draft, groups, categories, groupAvailable])
  const selectedAvailableCount = selectedGroups.reduce((total, group) => total + (group.enabledCount ?? 0), 0)
  const customCandidates = advanced && multiSelect ? visibleGroups.filter(groupAvailable) : []
  // 目录中的显式分类选择使用分类抽取，展开和折叠只影响浏览位置。
  const applyCategory = catalogOpen && !advanced && !multiSelect ? catalogCategoryDraft : null
  const applyNodeDraft = applyCategory ?? nodeDraft
  const applyCategoryIds = applyCategory?.categoryId == null ? null : applyCategory.includeDescendants === false
    ? new Set([applyCategory.categoryId]) : categoryIndex.descendantIds(applyCategory.categoryId)
  // 分类范围按顶层素材库统计，空库也属于该分类。
  const nodeLibraryCount = applyCategory ? materialHierarchyLibraries(groups, applyCategoryIds, applyCategory.contentMode ?? 'all').length : 0
  const nodeAvailableCount = catalogOpen && nodeDraft?.kind === 'library' ? materialHierarchyModules(groups, nodeDraft.groupId).filter(groupAvailable).length : 0
  const selectedLibraryId = nodeDraft?.kind === 'library' ? nodeDraft.groupId : draft?.kind === 'group' ? draft.groupId : null
  const selectedLibrary = selectedLibraryId === null ? null : groupById.get(selectedLibraryId)
  const canApplyBrowse = multiSelect || !browseGroup || selectedLibrary?.id === browseGroup.id || selectedLibrary?.parentGroupId === browseGroup.id
  // 空分类也可进入工作台；能否抽取由当前步骤的就绪检查与空态引导负责。
  const selectionIds = nodeSelection.kind === 'categories' ? nodeSelection.categoryIds : nodeSelection.groupIds
  const nodeSelectionReady = useMemo(() => {
    try { return selectionIds.length <= MAX_ARRAY_LENGTH && materialHierarchySourceCandidates(groups, categories, nodeSelection).length > 0 } catch { return false }
  }, [groups, categories, nodeSelection, selectionIds.length])
  const canApply = nodeBrowse ? nodeSelectionReady : mode === 'smartView' ? !smartEditing && (smartView?.itemCount ?? 0) > 0 : canApplyBrowse && (applyNodeDraft ? Boolean(onHierarchySourceChange && (applyCategory
    ? applyCategory.categoryId === null || categories.some((category) => category.id === applyCategory.categoryId)
    : nodeAvailableCount > 0)) : selectedAvailableCount > 0)
  const catalogRows = useMemo(() => materialGroupHierarchyRows(sortMaterialLibraryGroups(visibleGroups, libraryView.sort, pinnedGroupSet)), [visibleGroups, libraryView.sort, pinnedGroupSet])
  const paginationKey = JSON.stringify([browseKey, normalizedQuery, pinnedOnly, hideEmpty, advanced, libraryView.sort])
  if (catalogPagination && catalogPagination.key !== paginationKey) setCatalogPagination(null)
  const visibleCount = Math.min(catalogRows.length, catalogPagination?.key === paginationKey ? catalogPagination.count : INITIAL_SOURCE_LIBRARY_COUNT)
  const selectedIndex = applyCategory || selectedLibraryId === null ? -1 : catalogRows.findIndex(({ group }) => group.id === selectedLibraryId)
  // 首批之外的已选项单独放到顶部，短屏也能同时看到搜索和当前选择。
  const renderedRows = catalogRows.slice(0, visibleCount)
  if (selectedIndex >= visibleCount) renderedRows.unshift(catalogRows[selectedIndex])
  const nextCount = Math.min(catalogRows.length, visibleCount + MATERIAL_LIBRARY_PAGE_SIZE)
  const moreCount = nextCount - visibleCount - Number(selectedIndex >= visibleCount && selectedIndex < nextCount)
  // 打开目录和切换视图时定位选择；跟随尺寸变化，不监听用户滚动本身。
  useEffect(() => {
    if (!catalogOpen) return
    const list = groupListRef.current
    if (!list) return
    const revealSelection = () => {
      const control = list.querySelector('[aria-checked="true"]')
      const selected = control?.closest('.material-library-card')
      // 仅在卡片超出独立滚动区时补齐可见范围，首屏已可见时保持原位。
      if (!selected || list.scrollHeight <= list.clientHeight) return
      const viewport = list.getBoundingClientRect()
      const card = selected.getBoundingClientRect()
      const heading = list.querySelector('.material-library-list-heading')
      const visibleTop = viewport.top + (heading?.getBoundingClientRect().height ?? 0)
      // 窄屏可能放不下整卡及元数据，优先露出可操作的名称按钮，不能只露卡片尾部。
      const target = card.height > viewport.bottom - visibleTop ? control!.getBoundingClientRect() : card
      if (target.top < visibleTop) list.scrollTop += target.top - visibleTop
      else if (target.bottom > viewport.bottom) list.scrollTop += target.bottom - viewport.bottom
    }
    const frame = window.requestAnimationFrame(revealSelection)
    // 容器查询会在切换视图后重新排版卡片；跟随真实尺寸，不能沿用上一轮高度定位。
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(revealSelection)
    observer?.observe(list)
    const selected = list.querySelector('[aria-checked="true"]')?.closest('.material-library-card')
    if (selected) observer?.observe(selected)
    return () => { window.cancelAnimationFrame(frame); observer?.disconnect() }
  }, [catalogOpen, libraryView.view])
  useEffect(() => {
    const list = groupListRef.current
    list?.scrollTo({ top: 0, behavior: 'instant' })
    list?.parentElement?.scrollTo({ top: 0, behavior: 'instant' })
  }, [paginationKey])

  const { revealCategory } = outlinePreference
  useEffect(() => {
    if (openedFromNavigation && advanced) revealCategory(categoryIdFromKey(categoryKey))
  }, [advanced, categoryKey, openedFromNavigation, revealCategory])

  const close = () => {
    setSimpleVisited(false)
    setTemporaryDraft([])
    if (onCloseCategoryDialog) onCloseCategoryDialog()
    else setOpen(false)
  }
  const openPicker = () => {
    setSimpleVisited(Boolean(temporary?.items || temporary?.save?.session || temporary?.save?.positionCreation))
    setTemporaryDraft(temporary?.items ?? [])
    setTemporaryBusy(false)
    const nextCategoryKey = categoryKeyForScope(hierarchySource ?? scope, groups)
    // 已应用临时池或仍需确认保存时返回临时录入，其他来源保留分类草稿。
    setMode(temporary?.items || temporary?.save?.session || temporary?.save?.positionCreation ? 'simple' : 'group')
    setDraft(initialLibraryDraft())
    setNodeSelection(initialGenerationNodeSelection(hierarchySource, scope, groups))
    setLibraryDraft(hierarchySource?.kind === 'library' ? hierarchySource : null)
    setSmartDraft(initialSmartDraft())
    setSmartEditing(false)
    setAdvanced(initialAdvanced)
    setCategoryKey(categoryKeyForScope(scope ?? hierarchySource ?? null, groups))
    setCatalogCategory(initialCatalogCategory)
    setCatalogCategoryDraft(initialCategoryDraft)
    setCatalogGroupId(null)
    setCatalogBranches(new Map())
    setCatalogPagination(null)
    outlinePreference.revealCategory(categoryIdFromKey(nextCategoryKey))
    setQuery('')
    setPinnedOnly(false)
    // 每次打开恢复默认筛选，手动取消只影响当前弹窗。
    setHideEmpty(true)
    setApplyFailed(false)
    setOpen(true)
  }
  const changeKind = (kind: 'group' | 'category') => {
    setLibraryDraft(null)
    if (kind === draft?.kind) return
    if (kind === 'category') {
      setDraft({ kind, categoryId: categoryIdFromKey(categoryKey) })
      return
    }
    const currentGroup = visibleGroups.find((group) => canStoreMaterialItems(group) && groupAvailable(group))
    setDraft(currentGroup ? { kind, categoryId: currentGroup.categoryId ?? null, groupId: currentGroup.id } : fallbackScope(groups))
  }
  const toggleMultiSelect = (enabled: boolean) => {
    setCatalogCategoryDraft(null)
    setLibraryDraft(null)
    if (enabled) {
      // 延续明确选中的单库；从逐层分类或父库切换时，不带入隐藏的内容草稿。
      const group = !applyNodeDraft && draft?.kind === 'group' ? selectedGroups.find((group) => group.id === draft.groupId) : undefined
      setDraft({ kind: 'custom', groupIds: group ? [group.id] : [] })
      return
    }
    setCatalogGroupId(null)
    // 多个候选或当前筛选下不可见时，回到单选须明确点选，避免应用隐藏的库。
    const group = selectedGroups.length === 1 && visibleGroups.some((group) => group.id === selectedGroups[0].id) ? selectedGroups[0] : null
    setDraft(!group ? null : scope?.kind === 'group' && scope.groupId === group.id ? scope : { kind: 'group', categoryId: group.categoryId ?? null, groupId: group.id })
  }
  const selectCategory = (nextKey: CategoryKey) => {
    setCategoryKey(nextKey)
    const categoryId = categoryIdFromKey(nextKey)
    if (draft?.kind === 'category' && draft.categoryId !== categoryId) {
      setDraft({ ...draft, categoryId, itemSelection: { mode: 'all' }, selectionPath: undefined })
    }
  }
  const updateCustomGroups = (candidates: readonly MaterialGroup[], selected: boolean) => {
    if (draft?.kind !== 'custom') return
    const next = new Set(draftGroupIds)
    for (const group of candidates) {
      if (selected) next.add(group.id)
      else next.delete(group.id)
    }
    if (next.size === draftGroupIds.size) return
    setDraft({ ...draft, groupIds: [...next], itemSelection: undefined, selectionPath: undefined })
  }
  const activeDraft = mode === 'smartView' ? smartDraft : draft
  const apply = async () => {
    if (mode === 'simple') return
    if ((!nodeBrowse && !activeDraft && !applyNodeDraft) || !canApply || disabled || applyingRef.current) return
    applyingRef.current = true
    setApplying(true)
    setApplyFailed(false)
    try {
      const applied = nodeBrowse ? await onHierarchySourceChange?.(nodeSelection) : applyNodeDraft ? await onHierarchySourceChange?.(applyNodeDraft) : await onChange(activeDraft!)
      if (applied === false) { setApplyFailed(true); return }
      performSensoryFeedback('selection')
      close()
    } catch {
      setApplyFailed(true)
    } finally {
      applyingRef.current = false
      setApplying(false)
    }
  }

  const browsingGroup = selectedGroupId != null
    ? groupById.get(selectedGroupId) ?? null
    : null
  const scopeGroupId = scope?.kind === 'group' ? scope.groupId : null
  const browsingDiffersFromScope = Boolean(!hierarchySource && browsingGroup && canStoreMaterialItems(browsingGroup) && groupAvailable(browsingGroup) && browsingGroup.id !== scopeGroupId)
  const appliedLabel = temporary?.items ? `临时素材 · ${temporary.items.length} 条` : hierarchySource ? hierarchyScopeLabel(hierarchySource, groupById, categoryIndex) : generationScopeLabel(scope, groupById, categoryIndex, smartViews)
  const draftLabel = nodeBrowse ? generationNodeSelectionLabel(nodeSelection, groups, categories) : applyNodeDraft ? hierarchyScopeLabel(applyNodeDraft, groupById, categoryIndex)
    : mode === 'smartView' && !smartView ? '请选择智能集合'
      : generationScopeLabel(activeDraft, groupById, categoryIndex, smartViews)
  // 底部保留当前名称，完整路径可从树和标题属性查看，深层分类不会挤掉目录。
  const summaryLabel = nodeBrowse ? draftLabel : applyCategory ? applyCategory.categoryId === null ? '未分类' : categories.find((category) => category.id === applyCategory.categoryId)?.name ?? draftLabel : draftLabel
  const summaryCount = nodeBrowse ? selectionIds.length && !nodeSelectionReady ? '所选范围已失效，请重新选择或清空范围' : null : applyCategory ? `${nodeLibraryCount} 个顶层素材库`
    : nodeDraft ? `${nodeAvailableCount} 个可用素材库`
      : `${mode === 'smartView' ? smartView?.itemCount ?? 0 : selectedAvailableCount} 条可用素材`

  const selectLibraryGroup = (group: MaterialGroup) => {
    setCatalogCategoryDraft(null)
    if (!groupAvailable(group)) return
    if (!canStoreMaterialItems(group)) {
      if (onHierarchySourceChange) setLibraryDraft({ kind: 'library', groupId: group.id })
      return
    }
    setLibraryDraft(null)
    if (multiSelect) updateCustomGroups([group], !draftGroupIds.has(group.id))
    else if (draft?.kind !== 'group' || draft.groupId !== group.id) setDraft({ kind: 'group', categoryId: group.categoryId ?? null, groupId: group.id })
  }
  const selectBrowseCategory = (key: CategoryKey | 'all') => {
    if (advanced && key !== 'all') {
      // 已输入的高级搜索是全局的，主动选择分类时回到该分类的候选。
      setQuery('')
      selectCategory(key)
      return
    }
    setCatalogGroupId(null)
    setCatalogCategory(key)
    if (key !== 'all') setCatalogBranches((previous) => new Map(previous).set(key, true))
  }
  const selectBrowseNode = (key: string) => {
    if (!key.startsWith('library:')) {
      const category = key as CategoryKey
      // 多选时目录只改变浏览位置，不能用分类范围覆盖已勾选的组合。
      if (!advanced && !multiSelect && onHierarchySourceChange) {
        setCatalogCategoryDraft((current) => current
          ? { ...current, categoryId: categoryIdFromKey(category) }
          : categoryNodeSource(category))
      }
      selectBrowseCategory(category)
      return
    }
    const group = groupById.get(Number(key.slice('library:'.length)))
    if (!group) return
    setCatalogGroupId(group.id)
    const groupCategory: CategoryKey = group.categoryId == null ? 'unclassified' : `category:${group.categoryId}`
    setCatalogCategory(groupCategory)
    setCatalogBranches((previous) => new Map(previous).set(key, true))
    setQuery('')
    if (pinnedOnly && !pinnedGroupSet.has(group.id)) setPinnedOnly(false)
    if (!multiSelect) selectLibraryGroup(group)
  }
  const toggleAdvancedBrowse = () => {
    setCatalogCategoryDraft(null)
    if (advanced) {
      if (!multiSelect) changeKind('group')
      setCatalogCategory(categoryKey)
      setCatalogGroupId(null)
    } else if (catalogCategory !== 'all') selectCategory(catalogCategory)
    setAdvanced(!advanced)
  }
  const topLevelGroups = useMemo(() => catalogOpen ? groups.filter((group) => group.parentGroupId == null && isMaterialGroupUsable(group, groupById)) : [], [catalogOpen, groups, groupById])
  // 高级组合允许跨分类搜索；普通目录始终显示当前分类路径，即使结果相同。
  const browseScope = advanced && normalizedQuery
    ? { label: '搜索范围', path: '全部素材库' }
    : browseGroup ? { label: '当前素材库', path: `${materialGroupCategoryPath(browseGroup, categoryIndex, groupById)} › ${browseGroup.name}` }
      : browseCategory === 'all' ? null : { label: '当前分类', path: categoryIndex.path(browseCategoryId) }
  const containsBrowseSelection = (id: number) => browseCategoryId !== null && (id !== browseCategoryId || Boolean(browseGroup)) && categoryIndex.hasDescendant(id, browseCategoryId)
  const browseCategories = open && catalogVisible ? allCategoryRows.map(({ category, depth, hasChildren }) => {
    const key = `category:${category.id}`
    const expanded = !outlinePreference.collapsedCategoryIds.has(category.id)
    return {
      key,
      parentKey: depth === 0 ? null : `category:${category.parentId}`,
      depth,
      expanded: containsBrowseSelection(category.id) || (advanced ? expanded : catalogBranches.get(key) ?? (hasChildren && expanded)),
      hasChildren,
      label: category.name,
      path: categoryIndex.path(category.id),
      meta: <>{pinnedCategorySet.has(category.id) ? <Pin size={12} aria-label="已置顶" /> : null}<span>{category.groupCount}</span></>,
    }
  }) : []
  const browseNodes = !outlineChildren ? browseCategories : materialLibraryOutlineNodes([{
    key: 'unclassified', parentKey: null, depth: 0, label: '未分类',
    hasChildren: false, expanded: catalogBranches.get('unclassified') ?? false,
    meta: outlineChildren.get('unclassified')?.length ?? 0,
  }, ...browseCategories], outlineChildren, (key) => catalogBranches.get(key) ?? false)
  const toggleBrowseNode = (key: string) => {
    if (!advanced) {
      const node = browseNodes.find((entry) => entry.key === key)
      if (!node) return
      if (node.expanded && key !== browseKey) {
        // 折叠当前浏览节点的祖先时回到父级浏览，保留已选生成草稿。
        if (key === 'unclassified' && browseGroup && browseCategory === 'unclassified'
          || key.startsWith('category:') && containsBrowseSelection(Number(key.slice('category:'.length)))) selectBrowseCategory(key as CategoryKey)
        else if (browseGroup?.parentGroupId != null && key === `library:${browseGroup.parentGroupId}`) setCatalogGroupId(browseGroup.parentGroupId)
      }
      setCatalogBranches((previous) => new Map(previous).set(key, !node.expanded))
      return
    }
    const category = categories.find((entry) => `category:${entry.id}` === key)
    if (category) {
      if (!outlinePreference.collapsedCategoryIds.has(category.id) && containsBrowseSelection(category.id)) selectBrowseCategory(key as CategoryKey)
      outlinePreference.toggleCategory(category)
    }
  }
  const catalogSearch = (
    <BufferedSearchField
      ref={catalogSearchRef}
      autoFocus
      data-dialog-autofocus
      fieldClassName="generator-source-search"
      value={query}
      onValueChange={setQuery}
      aria-label="查找生成范围"
      placeholder="按名称、说明或分类路径查找素材库"
      commitDelayMs={0}
    />
  )
  const renderLibraryCards = () => {
    const list = libraryView.view === 'list'
    return renderedRows.map(({ group, nested }) => {
      const selected = applyNodeDraft ? applyNodeDraft.kind === 'library' && applyNodeDraft.groupId === group.id : draft?.kind === 'group'
        ? draft.groupId === group.id
        : draft?.kind === 'custom' && draftGroupIds.has(group.id)
      return (
        <article key={group.id} className={selected ? 'material-library-card selected' : 'material-library-card'} style={list && nested ? { marginInlineStart: 'var(--apple-space-4)' } : undefined}>
          <MaterialLibraryCardButton
            className="generator-source-group"
            group={group}
            locationLabel={materialGroupCategoryPath(group, categoryIndex, groupById)}
            showLocation
            active={scope?.kind === 'group' && scope.groupId === group.id}
            nameSuffix={pinnedGroupSet.has(group.id) ? <> <Pin size={12} aria-label="已置顶" /></> : undefined}
            role={multiSelect ? 'checkbox' : 'radio'}
            aria-checked={selected}
            disabled={!groupAvailable(group)}
            onClick={() => selectLibraryGroup(group)}
          />
          {list ? <MaterialLibraryRowMetadata group={group} /> : null}
        </article>
      )
    })
  }

  return (
    <>
      {!openedFromNavigation ? (
        <div className="generator-source-picker">
          <NativeButton
            className="generator-source-trigger"
            type="button"
            ref={triggerRef}
            disabled={!active || applying}
            aria-haspopup="dialog"
            aria-label="选择生成范围"
            aria-expanded={open}
            onClick={openPicker}
          >
            <Layers size={17} />
            <span><small>生成范围</small><strong>{appliedLabel}</strong></span>
            <ChevronRight size={16} />
          </NativeButton>
          {browsingDiffersFromScope && browsingGroup ? (
            <NativeButton
              className="generator-source-follow"
              type="button"
              disabled={disabled}
              onClick={() => void onChange({
                kind: 'group',
                groupId: browsingGroup.id,
                categoryId: browsingGroup.categoryId ?? null,
              })}
            >
              改用当前浏览的「{browsingGroup.name}」
            </NativeButton>
          ) : null}
        </div>
      ) : null}
      {open && active ? (
        <DialogPortal>
          <NativeDialog className="generator-source-dialog" overlayClassName="generator-source-backdrop" label="选择生成范围" title="选择生成范围" closeIcon={<NativeAssetIcon asset={closeAsset} size={18} />} onClose={close} data-dialog-busy={applying} onKeyDown={(event) => {
            // 录入弹窗不执行随机抽取，也不能让快捷键触发背景来源的生成。
            if (mode !== 'simple' || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey
              || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
            event.preventDefault()
            event.stopPropagation()
          }} footer={mode === 'simple' ? <><span className="generator-source-summary"><strong>暂存 {temporaryDraft.length} 条素材</strong><small>应用后在生成模块抽取，不保存历史。</small></span><div className="generator-source-apply"><NativeButton className="native-action-button" onClick={close}>取消</NativeButton><NativeButton className="native-action-button primary" disabled={!temporaryDraft.length || temporaryBusy || !temporary} onClick={() => { temporary?.onApply(temporaryDraft); close() }}>使用临时素材</NativeButton></div></> : (
            <>
              <span className="generator-source-summary" aria-live={nodeBrowse ? 'polite' : undefined}>{!nodeBrowse ? <small>{applyCategory ? '已选分类' : '已选择'}</small> : null}<strong title={draftLabel}>{summaryLabel}</strong>{applyFailed || summaryCount ? <small role="status">{applyFailed ? '范围未保存，请重试' : summaryCount}</small> : null}</span>
              <div className="generator-source-apply">
                <NativeButton className="native-action-button" disabled={applying} onClick={close}>取消</NativeButton>
                <NativeButton className="native-action-button primary" type="button" disabled={!canApply || disabled} busy={applying} busyLabel="正在应用范围" onClick={apply}>应用范围</NativeButton>
              </div>
            </>
          )}>
            <div className="generator-source-content" inert={applying}>
              <div className="generator-source-mode">
                <NativeSegmentedControl
                  label="生成范围类型"
                  value={mode}
                  onChange={(kind) => {
                    if (kind === mode) return
                    setApplyFailed(false)
                    setSmartEditing(false)
                    setMode(kind)
                    if (kind === 'simple') setSimpleVisited(true)
                  }}
                  options={[
                    { value: 'simple', label: '简单生成' },
                    { value: 'group', label: '素材库' },
                    { value: 'smartView', label: '智能集合' },
                  ]}
                />
              </div>
              {simpleVisited ? <div className="generator-source-browser" hidden={mode !== 'simple'} style={{ display: mode === 'simple' ? 'block' : 'none', overflow: 'auto' }}><DeferredComponent load={loadSimpleGeneration} componentProps={{ items: temporaryDraft, onChange: setTemporaryDraft, onBusyChange: setTemporaryBusy, groups, catalogGroups: sourceGroups, categories, saveDisabled: disabled, onLibrarySaved, save: temporary?.save }} label="简单生成" /></div> : null}
              {mode === 'simple' ? null : mode === 'smartView' ? <div className="generator-source-browser" style={{ display: 'block', overflow: 'auto' }}>
                <SmartViewSourcePanel
                  disabled={disabled}
                  groups={groups}
                  selectedId={smartView?.id ?? null}
                  views={smartViews}
                  onDelete={onDeleteSmartView}
                  onEditingChange={setSmartEditing}
                  onPreview={onPreviewSmartView}
                  onSave={onSaveSmartView}
                  onSelect={(smartViewId) => setSmartDraft((current) => current?.smartViewId === smartViewId ? current : { kind: 'smartView', smartViewId })}
                />
              </div> : nodeBrowse ? <GenerationNodeSourceBrowser key={open ? 'open' : 'closed'} groups={groups} categories={categories} pinnedCategoryIds={pinnedCategorySet} pinnedGroupIds={pinnedGroupSet} source={nodeSelection} onChange={setNodeSelection} onContentSource={(source) => { setDraft(source); setLibraryDraft(null); setCatalogCategoryDraft(null); setAdvanced(true) }} onAdvanced={() => { setLibraryDraft(null); setCatalogCategoryDraft(null); setAdvanced(true) }} /> : <>
                {!nodeDraft && draft?.kind === 'category' ? <div className="generator-source-tools">
                  <NativeCheckbox label="包含模块内素材" checked={draft.includeModules === true} onChange={(event) => setDraft({ ...draft, includeModules: event.target.checked, itemSelection: { mode: 'all' } })} />
                  <NativeCheckbox label="包含子分类" checked={draft.includeDescendants !== false} onChange={(event) => setDraft({ ...draft, includeDescendants: event.target.checked, itemSelection: { mode: 'all' } })} />
                </div> : null}
                <div className="generator-source-browser material-library-browser" style={{ '--material-category-sidebar-width': '220px' } as CSSProperties}>
                  <aside className="material-category-sidebar" aria-label="素材库大类">
                    <div className="material-category-heading"><strong>大类</strong><small>{categories.length}</small></div>
                    <div className="material-category-list">
                      <nav className="material-category-scope-list" aria-label="素材范围">
                        {!advanced ? <NativeButton className={browseKey === 'all' ? 'material-category-button active' : 'material-category-button'} aria-current={browseKey === 'all' ? 'page' : undefined} onClick={() => { setCatalogCategoryDraft(null); selectBrowseCategory('all') }}>
                          <span>全部素材库</span><small>{topLevelGroups.length}</small>
                        </NativeButton> : <NativeButton className={browseKey === 'unclassified' ? 'material-category-button active' : 'material-category-button'} aria-current={browseKey === 'unclassified' ? 'page' : undefined} onClick={() => selectBrowseCategory('unclassified')}>
                          <span>未分类</span><small>{topLevelGroups.filter((group) => group.categoryId == null).length}</small>
                        </NativeButton>}
                      </nav>
                      <small className="material-category-section-label">{advanced ? '自定义分类' : '分类与素材库'}</small>
                      <CategoryOutline
                        ariaLabel="生成范围分类"
                        className="material-category-outline"
                        treeOnly
                        selectedKey={browseKey === 'all' || advanced && browseKey === 'unclassified' ? null : browseKey}
                        nodes={browseNodes}
                        onSelect={selectBrowseNode}
                        onToggle={toggleBrowseNode}
                      />
                    </div>
                  </aside>
                  <div className="material-library-catalog">
                    {browseScope ? <MaterialLibraryCatalogScope {...browseScope} /> : null}
                    <MaterialLibraryViewControls preference={libraryView} onChange={setLibraryView} selection={{ search: catalogSearch, resultCount: visibleGroups.length }} />
                    <div className="generator-source-tools">
                      <NativeCheckbox checked={multiSelect} onChange={(event) => toggleMultiSelect(event.target.checked)} label="多选素材库" />
                      {!nodeDraft ? <NativeButton className="generator-source-advanced-toggle native-action-button compact" aria-expanded={advanced} onClick={toggleAdvancedBrowse}>{advanced ? '返回素材库' : '分类与自定义范围'}</NativeButton> : null}
                      <NativeCheckbox checked={pinnedOnly} onChange={(event) => setPinnedOnly(event.target.checked)} label="仅看置顶" />
                      {applyCategory && applyCategory.categoryId !== null ? (
                        <NativeCheckbox label="包含子分类" checked={applyCategory.includeDescendants !== false} onChange={(event) => setCatalogCategoryDraft({ ...applyCategory, includeDescendants: event.target.checked })} />
                      ) : null}
                      <NativeCheckbox ref={hideEmptyRef} checked={hideEmpty} onChange={(event) => setHideEmpty(event.target.checked)} label="隐藏空库" />
                    </div>
                    {/* 切换分类时从目录顶部浏览，已选范围仍由弹窗草稿保存。 */}
                    <div key={browseKey} className="material-library-grid generator-source-groups" data-view={libraryView.view} ref={groupListRef} role={multiSelect ? 'group' : 'radiogroup'} aria-label="素材库">
                      {libraryView.view === 'list' && visibleGroups.length ? <MaterialLibraryListHeading preference={libraryView} onChange={setLibraryView} /> : null}
                      {/* 范围直接由分类操作、库卡片及多选确定，不再增加一排类型切换。 */}
                      {advanced && !nodeDraft && !multiSelect && !normalizedQuery ? (
                        <NativeButton className={draft?.kind === 'category' ? 'generator-category-scope selected' : 'generator-category-scope'} type="button" onClick={() => changeKind('category')}>
                          <span><strong>使用整个大类</strong>{draft?.kind === 'category' ? <small>{selectedGroups.length} 个素材库 · {selectedAvailableCount} 条可用素材</small> : null}</span>
                        </NativeButton>
                      ) : null}
                      {customCandidates.length > 0 ? (
                        <div className="generator-custom-category-actions" role="group" aria-label="当前结果批量选择">
                          <span><strong>当前可选素材库</strong><small>{customCandidates.filter((group) => draftGroupIds.has(group.id)).length} / {customCandidates.length} 个素材库已选</small></span>
                          <NativeButton className="native-action-button" type="button" onClick={() => updateCustomGroups(customCandidates, true)}>全选</NativeButton>
                          <NativeButton className="native-action-button" type="button" onClick={() => updateCustomGroups(customCandidates, false)}>清空</NativeButton>
                        </div>
                      ) : null}
                      {renderLibraryCards()}
                      {!visibleGroups.length && (nodeDraft || draft?.kind !== 'category') ? (
                        <div className="generator-source-empty">
                          <strong>{emptyGroupsHidden ? '当前匹配的素材库均为空库' : '没有匹配的素材库'}</strong>
                          {emptyGroupsHidden ? <NativeButton className="native-action-button" onClick={() => {
                            hideEmptyRef.current?.focus()
                            setHideEmpty(false)
                          }}>显示空库</NativeButton> : <>
                            <small>可以切换大类或清除搜索条件。</small>
                            {normalizedQuery || pinnedOnly || hideEmpty ? <NativeButton className="native-action-button" onClick={(event) => {
                              // 空态操作完成后按钮会消失，把焦点交给仍可操作的控件。
                              const nextFocus = event.detail === 0 ? catalogSearchRef.current : hideEmptyRef.current
                              nextFocus?.focus()
                              setQuery('')
                              setPinnedOnly(false)
                              setHideEmpty(false)
                            }}>清除搜索与筛选</NativeButton> : null}
                          </>}
                        </div>
                      ) : null}
                    </div>
                    {moreCount > 0 ? <NativeButton className="load-more-button material-library-load-more" onClick={() => setCatalogPagination({ key: paginationKey, count: nextCount })}>继续显示 {moreCount} 个素材库</NativeButton> : null}
                  </div>
                </div>
              </>}
            </div>
          </NativeDialog>
        </DialogPortal>
      ) : null}
    </>
  )
}

function fallbackScope(groups: MaterialGroup[]): LibraryScopeDraft | null {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const group = groups.find((entry) => entry.contentMode !== 'modules' && isMaterialGroupUsable(entry, byId) && materialHierarchyAvailable(entry))
  return group ? { kind: 'group', categoryId: group.categoryId ?? null, groupId: group.id } : null
}

function categoryKeyForScope(scope: GenerationSourceScope | MaterialNodeDrawRequest['source'] | null, groups: MaterialGroup[]): CategoryKey {
  const categoryId = scope?.kind === 'group' || scope?.kind === 'library'
    ? groups.find((group) => group.id === scope.groupId)?.categoryId ?? null
    : scope?.kind === 'categories'
      ? scope.categoryIds[0] ?? null
      : scope?.kind === 'selection'
        ? groups.find((group) => scope.groupIds.includes(group.id))?.categoryId ?? null
      : scope?.kind === 'category'
      ? scope.categoryId
      : scope?.kind === 'custom'
        ? groups.find((group) => scope.groupIds.includes(group.id))?.categoryId ?? null
        : scope?.kind === 'smartView'
          ? groups[0]?.categoryId ?? null
        : groups[0]?.categoryId ?? null
  return categoryId == null ? 'unclassified' : `category:${categoryId}`
}

function categoryIdFromKey(key: CategoryKey) {
  return key === 'unclassified' ? null : Number(key.slice('category:'.length))
}

function categoryNodeSource(key: CategoryKey): CategoryNodeDraft {
  return { kind: 'category', categoryId: categoryIdFromKey(key), includeDescendants: true, contentMode: 'all' }
}

function groupMatchesCategory(group: MaterialGroup, key: CategoryKey, categoryIds: ReadonlySet<number> | null) {
  const categoryId = categoryIdFromKey(key)
  if (categoryId === null) return group.categoryId == null
  return group.categoryId != null && categoryIds?.has(group.categoryId) === true
}

function materialGroupCategoryPath(group: MaterialGroup, categoryIndex: MaterialCategoryIndex, groups: ReadonlyMap<number, MaterialGroup>) {
  const category = group.categoryId == null ? '未分类' : categoryIndex.path(group.categoryId)
  const parents: string[] = []
  const seen = new Set([group.id])
  let parent = groups.get(group.parentGroupId ?? 0)
  while (parent && !seen.has(parent.id)) { seen.add(parent.id); parents.unshift(parent.name); parent = groups.get(parent.parentGroupId ?? 0) }
  return [category, ...parents].join(' › ')
}

function hierarchyScopeLabel(source: MaterialNodeDrawRequest['source'], groups: ReadonlyMap<number, MaterialGroup>, categoryIndex: MaterialCategoryIndex) {
  if (source.kind === 'categories') return source.categoryIds.length === 1 ? `${categoryIndex.path(source.categoryIds[0])} · 大类` : `已选 ${source.categoryIds.length} 个大类`
  if (source.kind === 'selection') return generationNodeSelectionLabel(source, [...groups.values()], [])
  if (source.kind === 'category') return `${categoryIndex.path(source.categoryId)} · 素材库`
  const group = groups.get(source.groupId)
  return group ? `${materialGroupCategoryPath(group, categoryIndex, groups)} › ${group.name} · 素材库` : '素材库已失效'
}

function generationScopeLabel(
  scope: GenerationSourceScope | null,
  groups: ReadonlyMap<number, MaterialGroup>,
  categoryIndex: MaterialCategoryIndex,
  smartViews: SmartView[] = [],
) {
  if (!scope) return groups.size ? '选择生成范围' : '还没有素材库'
  if (scope.kind === 'custom') return `自定义组合 · ${scope.groupIds.filter((id) => groups.has(id)).length} 个素材库`
  if (scope.kind === 'smartView') {
    const view = smartViews.find((entry) => entry.id === scope.smartViewId)
    return view ? `${view.name} · ${view.itemCount} 条动态素材` : '智能集合已失效'
  }
  const categoryName = scope.categoryId == null
    ? '未分类'
    : categoryIndex.path(scope.categoryId)
  if (scope.kind === 'category') return `${categoryName} · ${scope.includeModules ? '全部素材（含模块）' : '普通素材库'}`
  const group = groups.get(scope.groupId)
  const path = group ? `${materialGroupCategoryPath(group, categoryIndex, groups)} › ${group.name}` : `${categoryName} › 素材库已失效`
  return `${path}${scope.version === 2 ? scope.contentScope === 'subtree' ? ' · 本库及全部子库' : ' · 本库素材' : scope.includeModules ? ' · 全部模块素材' : ''}`
}

type ResultSummary = {
  count: number
  densityLabel: string
  displayLabel: string
  sourceLabel: string
  text: string
  onCopy: () => void
  onExport: () => void
  onFullscreen: () => void
}

type DisplaySettings = {
  density: ResultDensity
  diagnosticsVisible: boolean
  mode: ResultDisplayMode
  onDensityChange: (density: ResultDensity) => void
  onDiagnosticsVisibleChange: (visible: boolean) => void
  onModeChange: (mode: ResultDisplayMode) => void
}

export type GeneratorInspectorProps = {
  basics: GenerationBasicsPanelProps
  display: DisplaySettings
  displayConfig?: DisplayConfigInspectorPanelProps
  fairness: RandomFairnessAnalysisPanelProps
  feedbackIntent?: { visible: boolean; onVisibleChange: (visible: boolean) => void }
  mixedGroups: MixedGroupsPanelProps
  nodeGeneration?: { summary: string }
  temporarySource?: boolean
  options: GenerationOptionsPanelProps
  pool: RandomPoolStatusPanelProps
  preset: GenerationPresetPanelProps
  result: ResultSummary
  rule: RandomRulePanelProps
  simulation: RandomSimulationPanelProps
  stats: RandomStatsPanelProps
}

/** Keeps generator presentation independent from the application orchestration layer. */
export function GeneratorInspector({
  basics,
  display,
  displayConfig,
  fairness,
  feedbackIntent,
  mixedGroups,
  nodeGeneration,
  temporarySource,
  options,
  pool,
  preset,
  result,
  rule,
  simulation,
  stats,
}: GeneratorInspectorProps) {
  const [reliableOpen, setReliableOpen] = useState(false)
  // 严格会话独立于当前素材来源，临时素材和逐层生成也可进入。
  const reliableTools = <>
    <NativeButton aria-expanded={reliableOpen} onClick={() => setReliableOpen(value => !value)}>严格抽奖与历史重演</NativeButton>
    {reliableOpen ? <DeferredComponent load={loadReliableRandom} componentProps={{}} label="严格抽奖" /> : null}
  </>
  // 节点规则属于当前步骤，避免侧栏继续编辑此前素材内容的来源与随机规则。
  if (nodeGeneration) return <div className="tab-page generator-page module-inspector-page"><NativeEmptyState title="素材库生成设置" description={<>{nodeGeneration.summary}<br />在当前生成设置中调整数量、候选和固定种子。</>} />{reliableTools}</div>
  const displayControls = (
    <>
      <ResultDisplayModeToggle mode={display.mode} onChange={display.onModeChange} />
      <ResultDensityToggle density={display.density} onChange={display.onDensityChange} />
    </>
  )

  // 临时池没有素材库的标签、配额与历史统计，检查器仅提供可用的本次生成设置。
  if (temporarySource) return <div className="tab-page generator-page module-inspector-page">
    <strong>临时素材生成</strong><small>生成记录不保存，离开生成模块后清空。</small>
    <GenerationBasicsPanel {...basics} /><GenerationOptionsPanel {...options} />
    <label><span>固定随机种子</span><BufferedTextField value={rule.randomSeed} onValueChange={rule.onRandomSeedChange} placeholder="留空则每次随机" /></label>
    <div className="generation-display-settings">{displayControls}</div>
    {reliableTools}
  </div>

  return (
    <div className="tab-page generator-page module-inspector-page">
      <section className="generator-result-summary">
        <small>结果</small>
        <strong>{result.count} 条</strong>
        <div><strong>来源</strong><small>{result.sourceLabel}</small></div>
        <div><strong>展示</strong><small>{result.displayLabel} · {result.densityLabel}</small></div>
        <div className="button-row">
          <NativeButton className="native-action-button" onClick={result.onCopy} disabled={!result.text}>复制</NativeButton>
          <NativeButton className="native-action-button" onClick={result.onExport} disabled={!result.text}>导出</NativeButton>
        </div>
      </section>

      <RandomPoolStatusPanel {...pool} />
      <GenerationSettingsLayers
        basic={(
          <>
            <div className="generation-display-settings">
              {displayControls}
            </div>
            <GenerationPresetPanel {...preset} management={false} />
            <section className="generator-core-rules">
              <strong>常用规则</strong>
              <label><span>固定随机种子</span><BufferedTextField data-testid="generation-fixed-seed" value={rule.randomSeed} onValueChange={rule.onRandomSeedChange} placeholder="留空则每次随机" /></label>
              <NativeCheckbox rootClassName="native-toggle" label="排除上次结果" checked={rule.excludePreviousResult} onChange={(event) => rule.onExcludePreviousResultChange(event.target.checked)} />
              <label><span>混合方式</span><NativeMenu aria-label="混合方式" value={rule.useMixedGroups ? 'groupRatio' : rule.randomWeightMode} disabled={rule.useMixedGroups} onChange={(event) => rule.onRandomWeightModeChange(event.target.value as RandomRulePanelProps['randomWeightMode'])}>
                {rule.useMixedGroups ? <option value="groupRatio">按素材库比例</option> : null}
                <option value="equal">按素材数量</option><option value="item">按素材权重</option>
              </NativeMenu></label>
            </section>
          </>
        )}
        advanced={(
          <>
            <GenerationPresetPanel {...preset} />
            <RandomRulePanel {...rule} />
            {feedbackIntent ? <NativeCheckbox rootClassName="native-toggle" checked={feedbackIntent.visible} label="记录本次生成意图" onChange={(event) => feedbackIntent.onVisibleChange(event.target.checked)} /> : null}
            <div className="generation-display-settings advanced">
              <span>展示与诊断</span>
              {displayControls}
              <NativeButton
                className={display.diagnosticsVisible ? 'native-action-button active' : 'native-action-button'}
                type="button"
                onClick={() => display.onDiagnosticsVisibleChange(!display.diagnosticsVisible)}
              >
                <Settings size={16} />
                <span>诊断信息</span>
              </NativeButton>
            </div>
            {displayConfig ? <DisplayConfigInspectorPanel {...displayConfig} /> : null}
            <MixedGroupsPanel {...mixedGroups} />
            <RandomStatsPanel {...stats} />
            <RandomSimulationPanel {...simulation} />
            <RandomFairnessAnalysisPanel {...fairness} />
            {reliableTools}
          </>
        )}
      />
    </div>
  )
}