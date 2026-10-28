import { Check, ChevronRight, Copy, Download, Layers, Maximize2, Search, Settings, X } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import '../styles/apple-category-outline.css'
import '../styles/apple-generator-source.css'
import '../styles/apple-generator-home.css'
import type { ResultDisplayMode } from '../displayEngine'
import type { ResultDensity } from '../resultTypes'
import { ResultDisplayModeToggle, ResultDensityToggle } from '../resultView'
import { CategoryOutline, DialogPortal, NativeButton, NativeInspectorSection, NativeSegmentedControl, NativeTextField } from '../ui/native'
import {
  DisplayConfigInspectorPanel,
  type DisplayConfigInspectorPanelProps,
} from './moduleInspectors'
import type { DbConfig, MaterialCategory, MaterialGroup } from './appSupport'
import { type GenerationSourceScope } from './generationSource'
import { createMaterialCategoryIndex, type MaterialCategoryIndex } from '../materialLibraryCategories'
import { useDialogA11y } from './dialogA11y'
import { performSensoryFeedback } from './sensoryFeedback'
import { useMaterialCategoryOutlinePreference } from './useMaterialCategoryOutlinePreference'
import { SmartViewSourcePanel } from './smartViewEditor'
import type { SmartView, SmartViewDraft, SmartViewPreview } from './smartViews'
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
type CategoryKey = `category:${number}` | 'unclassified'

export type GeneratorWorkspaceOverviewProps = {
  busy: boolean
  categories: MaterialCategory[]
  dbConfig: DbConfig
  description: string
  disabled: boolean
  groups: MaterialGroup[]
  options: GenerationOptionsPanelProps
  scope: GenerationSourceScope | null
  selectedGroupId?: number | null
  statusOk: boolean
  smartViews: SmartView[]
  basics: GenerationBasicsPanelProps
  onDeleteSmartView: (id: number) => Promise<void>
  onGenerate: () => void
  onImportDocument?: () => void
  onOpenRules?: () => void
  onPreviewSmartView: (draft: SmartViewDraft) => Promise<SmartViewPreview>
  onSaveSmartView: (draft: SmartViewDraft) => Promise<SmartView>
  onScopeChange: (scope: GenerationSourceScope) => boolean | void | Promise<boolean | void>
}

/** Presents one coherent source model for a library, a whole category, or a custom mix. */
/* 中文注释：数量/格式/是否重复放在工作台，避免只藏在默认关闭的检查器里。 */
export function GeneratorWorkspaceOverview({
  basics,
  busy,
  categories,
  dbConfig,
  description,
  disabled,
  groups,
  options,
  scope,
  selectedGroupId = null,
  statusOk,
  smartViews,
  onDeleteSmartView,
  onGenerate,
  onImportDocument,
  onOpenRules,
  onPreviewSmartView,
  onSaveSmartView,
  onScopeChange,
}: GeneratorWorkspaceOverviewProps) {
  return (
    <>
      <header className="module-page-header generator-home-heading" data-workspace-page-title tabIndex={-1}>
        <div>
          <span className="eyebrow">生成工作台</span>
          <h1>随机生成</h1>
          <small>把积累的素材，变成下一次灵感。</small>
        </div>
        {onImportDocument ? (
          <NativeButton className="native-action-button generator-home-import" onClick={onImportDocument} disabled={!statusOk || busy}>
            导入资料
          </NativeButton>
        ) : null}
      </header>
      {/* 常用设置复用领域面板；高级规则继续交给检查器，避免产生两份配置状态。 */}
      <section className="generator-home-settings" aria-label="生成设置">
        <h2>生成设置</h2>
        <div className="generator-home-source">
          <span className="generator-home-field-label">生成范围</span>
          <GeneratorSourcePicker
            categories={categories}
            dbConfig={dbConfig}
            disabled={!statusOk || busy || !groups.length}
            groups={groups}
            scope={scope}
            selectedGroupId={selectedGroupId}
            smartViews={smartViews}
            onDeleteSmartView={onDeleteSmartView}
            onPreviewSmartView={onPreviewSmartView}
            onSaveSmartView={onSaveSmartView}
            onChange={onScopeChange}
          />
          <small>{description}</small>
        </div>
        <div className="generator-quick-controls">
          <GenerationBasicsPanel {...basics} />
          <GenerationOptionsPanel {...options} />
        </div>
        {onOpenRules ? (
          <NativeButton className="generator-home-rules" onClick={onOpenRules}>
            <span>更多规则</span><ChevronRight size={20} />
          </NativeButton>
        ) : null}
        <NativeButton
          className="generate-button"
          data-testid="generation-submit"
          onClick={onGenerate}
          disabled={disabled}
        >
          <span>{busy ? '正在生成…' : '开始生成'}</span>
        </NativeButton>
        <p className="generator-home-persistence">切换模块会保留本次结果。<br />重新打开应用时，显示上次生成历史。</p>
      </section>
      {onOpenRules ? (
        <NativeButton className="native-action-button generator-home-mobile-rules" onClick={onOpenRules}>更多规则</NativeButton>
      ) : null}
    </>
  )
}

function GeneratorSourcePicker({
  categories,
  dbConfig,
  disabled,
  groups,
  scope,
  selectedGroupId,
  smartViews,
  onDeleteSmartView,
  onPreviewSmartView,
  onSaveSmartView,
  onChange,
}: {
  categories: MaterialCategory[]
  dbConfig: DbConfig
  disabled: boolean
  groups: MaterialGroup[]
  scope: GenerationSourceScope | null
  selectedGroupId?: number | null
  smartViews: SmartView[]
  onDeleteSmartView: (id: number) => Promise<void>
  onPreviewSmartView: (draft: SmartViewDraft) => Promise<SmartViewPreview>
  onSaveSmartView: (draft: SmartViewDraft) => Promise<SmartView>
  onChange: (scope: GenerationSourceScope) => boolean | void | Promise<boolean | void>
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<GenerationSourceScope | null>(scope)
  const [categoryKey, setCategoryKey] = useState<CategoryKey>(() => categoryKeyForScope(scope, groups))
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories), [categories])
  const outlinePreference = useMaterialCategoryOutlinePreference(dbConfig, 'generator', categories, categoryIndex)
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const allCategoryRows = useMemo(
    // 分类组件自行折叠桌面树；移动端逐层下钻必须保留全部节点。
    () => categoryIndex.visibleRows(new Set(categories.map((category) => category.id))),
    [categories, categoryIndex],
  )
  const selectedCategoryId = categoryIdFromKey(categoryKey)
  const selectedCategoryIds = useMemo(
    () => selectedCategoryId === null ? null : categoryIndex.descendantIds(selectedCategoryId),
    [categoryIndex, selectedCategoryId],
  )
  const visibleGroups = groups.filter((group) => {
    if (normalizedQuery) {
      const categoryName = group.categoryId == null ? '未分类' : categoryIndex.path(group.categoryId)
      return `${group.name} ${categoryName}`.toLocaleLowerCase().includes(normalizedQuery)
    }
    return groupMatchesCategory(group, categoryKey, selectedCategoryIds)
  })
  const draftGroupIds = draft?.kind === 'custom' ? new Set(draft.groupIds) : new Set<number>()
  const draftCategoryId = draft?.kind === 'category'
    ? draft.categoryId
    : categoryIdFromKey(categoryKey)
  const categoryIds = useMemo(
    () => draftCategoryId === null ? null : categoryIndex.descendantIds(draftCategoryId),
    [categoryIndex, draftCategoryId],
  )
  const categoryGroups = groups.filter((group) => categoryIds === null
    ? group.categoryId == null
    : group.categoryId != null && categoryIds.has(group.categoryId))
  const categoryAvailableCount = categoryGroups.reduce((total, group) => total + (group.enabledCount ?? 0), 0)
  const canApply = draft?.kind === 'group'
    ? groups.some((group) => group.id === draft.groupId && (group.enabledCount ?? 0) > 0)
    : draft?.kind === 'category'
      ? categoryAvailableCount > 0
      : draft?.kind === 'custom'
        ? groups.some((group) => draftGroupIds.has(group.id) && (group.enabledCount ?? 0) > 0)
        : draft?.kind === 'smartView'
          ? (smartViews.find((view) => view.id === draft.smartViewId)?.itemCount ?? 0) > 0
        : false

  const close = useCallback(() => setOpen(false), [])
  useDialogA11y({
    active: open,
    activeKey: `generator-source:${draft?.kind ?? 'group'}:${categoryKey}`,
    onEscape: close,
    resolveRestoreFocusTarget: () => triggerRef.current,
  })
  const openPicker = () => {
    const nextCategoryKey = categoryKeyForScope(scope, groups)
    setDraft(scope ?? fallbackScope(groups))
    setCategoryKey(nextCategoryKey)
    outlinePreference.revealCategory(categoryIdFromKey(nextCategoryKey))
    setQuery('')
    setOpen(true)
  }
  const changeKind = (kind: GenerationSourceScope['kind']) => {
    if (kind === 'smartView') {
      const smartViewId = draft?.kind === 'smartView' ? draft.smartViewId : smartViews[0]?.id
      if (smartViewId) setDraft({ kind, smartViewId })
      return
    }
    if (kind === 'category') {
      setDraft({ kind, categoryId: categoryIdFromKey(categoryKey) })
      return
    }
    if (kind === 'custom') {
      const currentIds = draft?.kind === 'custom'
        ? draft.groupIds
        : draft?.kind === 'group'
          ? [draft.groupId]
          : categoryGroups.map((group) => group.id)
      setDraft({ kind, groupIds: currentIds })
      return
    }
    const currentGroup = draft?.kind === 'group'
      ? groups.find((group) => group.id === draft.groupId)
      : visibleGroups[0] ?? groups[0]
    if (currentGroup) setDraft({ kind, categoryId: currentGroup.categoryId ?? null, groupId: currentGroup.id })
  }
  const selectCategory = (nextKey: CategoryKey) => {
    setCategoryKey(nextKey)
    if (draft?.kind === 'category') setDraft({ kind: 'category', categoryId: categoryIdFromKey(nextKey) })
  }
  const toggleCategory = (category: MaterialCategory) => {
    const selectedCategoryId = categoryIdFromKey(categoryKey)
    const willCollapse = !outlinePreference.collapsedCategoryIds.has(category.id)
    if (willCollapse && selectedCategoryId !== null && selectedCategoryId !== category.id) {
      if (categoryIndex.hasDescendant(category.id, selectedCategoryId)) selectCategory(`category:${category.id}`)
    }
    outlinePreference.toggleCategory(category)
  }
  const toggleCustomGroup = (groupId: number) => {
    const next = new Set(draftGroupIds)
    if (next.has(groupId)) next.delete(groupId)
    else next.add(groupId)
    setDraft({ kind: 'custom', groupIds: [...next] })
  }
  const selectCategoryGroups = (selected: boolean) => {
    const next = new Set(draftGroupIds)
    for (const group of categoryGroups) {
      if (selected) next.add(group.id)
      else next.delete(group.id)
    }
    setDraft({ kind: 'custom', groupIds: [...next] })
  }
  const apply = async () => {
    if (!draft || !canApply) return
    if (await onChange(draft) === false) return
    performSensoryFeedback('selection')
    close()
  }

  const browsingGroup = selectedGroupId != null
    ? groups.find((group) => group.id === selectedGroupId) ?? null
    : null
  const scopeGroupId = scope?.kind === 'group' ? scope.groupId : null
  const browsingDiffersFromScope = Boolean(browsingGroup && browsingGroup.id !== scopeGroupId)

  return (
    <div className="generator-source-picker">
      <NativeButton
        className="generator-source-trigger"
        type="button"
        ref={triggerRef}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-label="选择生成范围"
        aria-expanded={open}
        onClick={openPicker}
      >
        <Layers size={17} />
        <span><small>生成范围</small><strong>{generationScopeLabel(scope, groups, categoryIndex, smartViews)}</strong></span>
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
      {open ? (
        <DialogPortal>
          <section
            className="generator-source-backdrop"
            data-dialog-root
            role="dialog"
            aria-modal="true"
            aria-label="选择生成范围"
            onMouseDown={(event) => {
            if (event.target === event.currentTarget) close()
          }}>
            <div
              className="generator-source-dialog"
              onKeyDown={(event) => {
                if (event.key === 'Escape') close()
              }}
            >
              <header>
                <span><small>随机生成</small><strong>选择生成范围</strong></span>
                <NativeButton className="native-icon-action" type="button" aria-label="关闭生成范围" title="关闭" onClick={close}><X size={18} /></NativeButton>
              </header>
              <div className="generator-source-mode">
                <NativeSegmentedControl
                  label="生成范围类型"
                  value={draft?.kind ?? 'group'}
                  onChange={changeKind}
                  options={[
                    { value: 'group', label: '单个素材库' },
                    { value: 'category', label: '整个大类' },
                    { value: 'custom', label: '自定义组合' },
                    { value: 'smartView', label: '智能集合' },
                  ]}
                />
              </div>
              {draft?.kind !== 'smartView' ? <label className="generator-source-search">
                <Search size={16} />
                <NativeTextField
                  autoFocus
                  data-dialog-autofocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索大类或素材库"
                  aria-label="搜索大类或素材库"
                />
              </label> : null}
              {draft?.kind === 'smartView' ? (
                <SmartViewSourcePanel
                  disabled={disabled}
                  groups={groups}
                  selectedId={draft.smartViewId}
                  views={smartViews}
                  onDelete={onDeleteSmartView}
                  onPreview={onPreviewSmartView}
                  onSave={onSaveSmartView}
                  onSelect={(smartViewId) => setDraft({ kind: 'smartView', smartViewId })}
                />
              ) : <div className="generator-source-browser">
                <nav aria-label="素材库大类">
                  <NativeButton
                    className={categoryKey === 'unclassified' ? 'generator-source-category-scope active' : 'generator-source-category-scope'}
                    type="button"
                    aria-current={categoryKey === 'unclassified' ? 'page' : undefined}
                    onClick={() => selectCategory('unclassified')}
                  >
                    <span><strong>未分类</strong><small>{groups.filter((group) => group.categoryId == null).length} 个素材库</small></span>
                  </NativeButton>
                  <CategoryOutline
                    ariaLabel="生成范围分类"
                    className="generator-category-outline"
                    density="comfortable"
                    mobileRootLabel="素材分类"
                    selectedKey={categoryKey.startsWith('category:') ? categoryKey : null}
                    nodes={allCategoryRows.map(({ category, depth, hasChildren }) => ({
                      key: `category:${category.id}`,
                      parentKey: category.parentId == null ? null : `category:${category.parentId}`,
                      depth,
                      expanded: !outlinePreference.collapsedCategoryIds.has(category.id),
                      hasChildren,
                      label: category.name,
                      path: categoryIndex.path(category.id),
                      description: `${category.groupCount} 个库 · ${category.itemCount} 条`,
                    }))}
                    onSelect={(key) => selectCategory(key as CategoryKey)}
                    onToggle={(key) => {
                      const category = categories.find((entry) => entry.id === Number(key.slice('category:'.length)))
                      if (category) toggleCategory(category)
                    }}
                  />
                </nav>
                <div className="generator-source-groups" role={draft?.kind === 'custom' ? 'group' : 'radiogroup'} aria-label="素材库">
                  {draft?.kind === 'category' && !normalizedQuery ? (
                    <NativeButton className={categoryAvailableCount ? 'generator-category-scope selected' : 'generator-category-scope disabled'} type="button" disabled={!categoryAvailableCount} onClick={() => setDraft({ kind: 'category', categoryId: categoryIdFromKey(categoryKey) })}>
                      <span><strong>使用整个大类</strong><small>{categoryGroups.length} 个素材库 · {categoryAvailableCount} 条可用素材</small></span>
                      {categoryAvailableCount ? <Check size={18} /> : null}
                    </NativeButton>
                  ) : null}
                  {draft?.kind === 'custom' && !normalizedQuery && categoryGroups.length ? (
                    <div className="generator-custom-category-actions" role="group" aria-label="当前分类批量选择">
                      <span><strong>当前分类子树</strong><small>{categoryGroups.filter((group) => draftGroupIds.has(group.id)).length} / {categoryGroups.length} 个素材库已选</small></span>
                      <NativeButton className="native-action-button" type="button" onClick={() => selectCategoryGroups(true)}>全选</NativeButton>
                      <NativeButton className="native-action-button" type="button" onClick={() => selectCategoryGroups(false)}>清空</NativeButton>
                    </div>
                  ) : null}
                  {visibleGroups.map((group) => {
                    const selected = draft?.kind === 'group'
                      ? draft.groupId === group.id
                      : draft?.kind === 'custom' && draftGroupIds.has(group.id)
                    return (
                      <NativeButton
                        className={selected ? 'generator-source-group selected' : 'generator-source-group'}
                        type="button"
                        key={group.id}
                        role={draft?.kind === 'custom' ? 'checkbox' : 'radio'}
                        aria-checked={selected}
                        disabled={draft?.kind === 'category' || !(group.enabledCount ?? 0)}
                        onClick={() => {
                          if (draft?.kind === 'custom') toggleCustomGroup(group.id)
                          else setDraft({ kind: 'group', categoryId: group.categoryId ?? null, groupId: group.id })
                        }}
                      >
                        <span><strong>{group.name}</strong><small>{group.enabledCount ?? 0} 可用 / {group.itemCount} 条素材 · {materialGroupCategoryPath(group, categoryIndex)}</small></span>
                        {selected ? <Check size={17} /> : null}
                      </NativeButton>
                    )
                  })}
                  {!visibleGroups.length && draft?.kind !== 'category' ? (
                    <div className="generator-source-empty"><strong>没有匹配的素材库</strong><small>可以切换大类或清除搜索条件。</small></div>
                  ) : null}
                </div>
              </div>}
              <footer>
                <span><small>当前选择</small><strong>{generationScopeLabel(draft, groups, categoryIndex, smartViews)}</strong></span>
                <NativeButton className="native-action-button primary" type="button" disabled={!canApply} onClick={() => void apply()}>
                  <Check size={17} /><span>{canApply ? '使用此范围' : '还没有可用素材'}</span>
                </NativeButton>
              </footer>
            </div>
          </section>
        </DialogPortal>
      ) : null}
    </div>
  )
}

function fallbackScope(groups: MaterialGroup[]): GenerationSourceScope | null {
  const group = groups[0]
  return group ? { kind: 'group', categoryId: group.categoryId ?? null, groupId: group.id } : null
}

function categoryKeyForScope(scope: GenerationSourceScope | null, groups: MaterialGroup[]): CategoryKey {
  const categoryId = scope?.kind === 'group'
    ? groups.find((group) => group.id === scope.groupId)?.categoryId ?? null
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

function groupMatchesCategory(group: MaterialGroup, key: CategoryKey, categoryIds: ReadonlySet<number> | null) {
  const categoryId = categoryIdFromKey(key)
  if (categoryId === null) return group.categoryId == null
  return group.categoryId != null && categoryIds?.has(group.categoryId) === true
}

function materialGroupCategoryPath(group: MaterialGroup, categoryIndex: MaterialCategoryIndex) {
  return group.categoryId == null ? '未分类' : categoryIndex.path(group.categoryId)
}

function generationScopeLabel(
  scope: GenerationSourceScope | null,
  groups: MaterialGroup[],
  categoryIndex: MaterialCategoryIndex,
  smartViews: SmartView[] = [],
) {
  if (!scope) return groups.length ? '选择生成范围' : '还没有素材库'
  if (scope.kind === 'custom') return `自定义组合 · ${scope.groupIds.filter((id) => groups.some((group) => group.id === id)).length} 个素材库`
  if (scope.kind === 'smartView') {
    const view = smartViews.find((entry) => entry.id === scope.smartViewId)
    return view ? `${view.name} · ${view.itemCount} 条动态素材` : '智能集合已失效'
  }
  const categoryName = scope.categoryId == null
    ? '未分类'
    : categoryIndex.path(scope.categoryId)
  if (scope.kind === 'category') return `${categoryName} · 全部素材库`
  const groupName = groups.find((group) => group.id === scope.groupId)?.name ?? '素材库已失效'
  return `${categoryName} › ${groupName}`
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
  mixedGroups: MixedGroupsPanelProps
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
  display,
  displayConfig,
  fairness,
  mixedGroups,
  pool,
  preset,
  result,
  rule,
  simulation,
  stats,
}: GeneratorInspectorProps) {
  const displayControls = (
    <>
      <ResultDisplayModeToggle mode={display.mode} onChange={display.onModeChange} />
      <ResultDensityToggle density={display.density} onChange={display.onDensityChange} />
    </>
  )

  return (
    <div className="tab-page generator-page module-inspector-page">
      <NativeInspectorSection
        eyebrow="结果"
        title={`${result.count} 条`}
        actions={(
          <NativeButton
            className="native-icon-action compact"
            type="button"
            title="全屏预览"
            onClick={result.onFullscreen}
            disabled={!result.text}
          >
            <Maximize2 size={15} />
          </NativeButton>
        )}
      >
        <div className="module-inspector-stats">
          <span>来源</span>
          <strong>{result.sourceLabel}</strong>
          <span>展示</span>
          <strong>{result.displayLabel} · {result.densityLabel}</strong>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button" type="button" onClick={result.onCopy} disabled={!result.text}>
            <Copy size={16} />
            <span>复制</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={result.onExport} disabled={!result.text}>
            <Download size={16} />
            <span>导出</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <RandomPoolStatusPanel {...pool} />
      <GenerationSettingsLayers
        basic={(
          <>
            <div className="generation-display-settings">
              <span>结果展示</span>
              {displayControls}
            </div>
            <GenerationPresetPanel {...preset} management={false} />
          </>
        )}
        advanced={(
          <>
            <GenerationPresetPanel {...preset} />
            <RandomRulePanel {...rule} />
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
          </>
        )}
      />
    </div>
  )
}