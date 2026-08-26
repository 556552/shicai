import { ArrowRight, ChevronRight, Command, History, Layers, Pin, Quote, RotateCcw, Save, Settings, Tags, Upload, X } from 'lucide-react'
import { useState, type Ref } from 'react'
import { BufferedSearchField, NativeButton, NativeSegmentedControl } from '../ui/native'
import type {
  GlobalSearchKind,
  GlobalSearchMode,
  GlobalSearchResponse,
  GlobalSearchResult,
  SavedGlobalSearch,
  SearchIndexOverview,
} from './globalSearchTypes'
import type { PinnedMaterialGroup } from './materialGroupPinPreference'
import type { RecentOpenEntry } from './userExperience'
import { WorkspaceIcon, type WorkspaceIconSize } from './workspaceIdentity'
import {
  normalizeWorkspaceModuleOrder,
  preloadWorkspaceModule,
  workspaceModuleDescription,
  workspaceModuleAllowed,
  workspaceModuleLabel,
  workspaceSidebarPlacement,
  type WorkspaceModule,
} from './workspaceRegistry'

export type { WorkspaceModule } from './workspaceRegistry'

export type WorkspaceNavigationProps = {
  activeModule: WorkspaceModule
  randomCandidateSummary: string
  historyTotal: number | undefined
  memoryDueCount: number
  materialTotalCount: number
  moduleOrder: WorkspaceModule[]
  permissions?: ReadonlySet<string>
  recentOpenEntries: RecentOpenEntry[]
  pinnedMaterialGroups: PinnedMaterialGroup[]
  globalSearchBusy: boolean
  globalSearchMode: GlobalSearchMode
  globalSearchIndex: SearchIndexOverview | null
  globalSearchRebuilding: boolean
  globalSearchQuery: string
  globalSearchResult: GlobalSearchResponse | null
  globalSearchRecent: string[]
  globalSearchSaved: SavedGlobalSearch[]
  globalSearchInputRef?: Ref<HTMLInputElement>
  onOpenModule: (module: WorkspaceModule) => void
  onOpenPinnedGroup: (groupId: number) => void
  onOpenRecentEntry: (entry: RecentOpenEntry) => void
  onUnpinPinnedGroup: (groupId: number) => void
  onGlobalSearchQueryChange: (value: string) => void
  onGlobalSearchModeChange: (mode: GlobalSearchMode) => void
  onRebuildGlobalSearchIndex: () => void | Promise<unknown>
  onSaveGlobalSearch: () => void
  onRemoveSavedGlobalSearch: (id: string) => void
  onOpenGlobalSearchResult: (result: GlobalSearchResult) => void
}

function moduleRowClass(activeModule: WorkspaceModule, module: WorkspaceModule) {
  return activeModule === module ? 'module-nav-row active' : 'module-nav-row'
}

function globalSearchIcon(kind: GlobalSearchKind) {
  if (kind === 'material') return <Layers size={16} />
  if (kind === 'quote') return <Quote size={16} />
  if (kind === 'history') return <History size={16} />
  if (kind === 'import') return <Upload size={16} />
  return <Tags size={16} />
}

function globalSearchModeLabel(mode: GlobalSearchMode | 'lexical' | 'semantic' | 'hybrid') {
  if (mode === 'lexical') return '全文'
  if (mode === 'semantic') return '语义'
  if (mode === 'hybrid') return '混合'
  return '自动'
}

function semanticSearchDisabled(index: SearchIndexOverview | null | undefined) {
  return Boolean(index && (!index.enabled || index.embedding.provider === 'disabled'))
}

function searchIndexStatusLabel(status: string, semanticDisabled = false, embeddingCount = 0) {
  if (semanticDisabled && (status === 'degraded' || status === 'error')) return '语义索引未启用'
  if (status === 'ready') return '索引就绪'
  if (status === 'indexing') return '正在索引'
  if (status === 'degraded') return embeddingCount > 0 ? '索引降级' : '语义未就绪'
  if (status === 'error') return '索引异常'
  return '索引待命'
}

function workspaceModuleIcon(module: WorkspaceModule, size: WorkspaceIconSize = 'navigation') {
  return <WorkspaceIcon module={module} size={size} />
}

export function WorkspaceNavigation({
  activeModule,
  randomCandidateSummary,
  historyTotal,
  memoryDueCount,
  materialTotalCount,
  moduleOrder,
  permissions,
  recentOpenEntries,
  pinnedMaterialGroups,
  globalSearchBusy,
  globalSearchMode,
  globalSearchIndex,
  globalSearchRebuilding,
  globalSearchQuery,
  globalSearchResult,
  globalSearchRecent,
  globalSearchSaved,
  globalSearchInputRef,
  onOpenModule,
  onOpenPinnedGroup,
  onOpenRecentEntry,
  onUnpinPinnedGroup,
  onGlobalSearchQueryChange,
  onGlobalSearchModeChange,
  onRebuildGlobalSearchIndex,
  onSaveGlobalSearch,
  onRemoveSavedGlobalSearch,
  onOpenGlobalSearchResult,
}: WorkspaceNavigationProps) {
  const visibleGlobalSearchGroups = globalSearchResult?.groups.filter((group) => group.count > 0) ?? []
  const semanticDisabled = semanticSearchDisabled(globalSearchIndex)
  const retrieval = globalSearchResult?.retrieval
  const retrievalIndex = retrieval?.index ?? globalSearchIndex
  const hasGlobalSearchShortcuts = !globalSearchQuery.trim() && (globalSearchRecent.length > 0 || globalSearchSaved.length > 0)
  const normalizedModuleOrder = normalizeWorkspaceModuleOrder(moduleOrder)
    .filter((module) => workspaceModuleAllowed(module, permissions))
  // 中文注释：核心叙事常驻顶层，「更多」分组默认折叠；切到组内模块时自动展开，避免选中项被藏起。
  const primarySidebarModules = normalizedModuleOrder.filter((module) => workspaceSidebarPlacement(module) === 'primary')
  const moreSidebarModules = normalizedModuleOrder.filter((module) => workspaceSidebarPlacement(module) === 'more')
  const effectiveActiveModule = activeModule
  const [moreGroupState, setMoreGroupState] = useState(() => ({
    activeModule,
    expanded: workspaceSidebarPlacement(activeModule) === 'more',
  }))
  // 中文注释：切入组内模块时直接派生展开态，避免 effect 同步状态产生额外渲染；
  // 用户随后仍可显式折叠，手动展开偏好也会在切换模块后保留。
  const moreGroupExpanded = moreGroupState.activeModule === activeModule
    ? moreGroupState.expanded
    : workspaceSidebarPlacement(activeModule) === 'more' || moreGroupState.expanded
  const visibleRecentOpenEntries = recentOpenEntries.filter(
    (entry) => entry.kind !== 'module' || entry.module !== effectiveActiveModule,
  )
  const moduleMetrics = {
    history: historyTotal,
    materials: materialTotalCount,
    memory: memoryDueCount,
    random: randomCandidateSummary,
  }

  return (
    <nav className="workspace-module-nav" aria-label="工作区模块">
      <div className="global-search-panel" aria-label="全局搜索">
        <div className="global-search-field-row">
          <BufferedSearchField
            aria-label="全局搜索"
            ref={globalSearchInputRef}
            value={globalSearchQuery}
            onValueChange={onGlobalSearchQueryChange}
            placeholder="搜索素材、历史、标签"
          />
          <NativeButton
            className="global-search-icon-button"
            type="button"
            title="保存搜索条件"
            aria-label="保存搜索条件"
            disabled={!globalSearchQuery.trim()}
            onClick={onSaveGlobalSearch}
          >
            <Save size={15} />
          </NativeButton>
        </div>
        <div className="global-search-control-row">
          <NativeSegmentedControl<GlobalSearchMode>
            className="global-search-mode-control"
            label="检索模式"
            value={globalSearchMode}
            onChange={onGlobalSearchModeChange}
            options={[
              { value: 'auto', label: '自动', title: '优先混合检索，不可用时自动降级' },
              { value: 'lexical', label: '全文', title: '仅使用数据库全文检索' },
              { value: 'semantic', label: '语义', title: '仅使用模型向量召回' },
              { value: 'hybrid', label: '混合', title: '全文与向量融合后模型重排' },
            ]}
          />
          <NativeButton
            className="global-search-rebuild-button"
            type="button"
            title="后台重建模型搜索索引"
            aria-label="后台重建模型搜索索引"
            disabled={globalSearchRebuilding || !globalSearchIndex?.enabled}
            onClick={() => void onRebuildGlobalSearchIndex()}
          >
            <RotateCcw size={13} />
          </NativeButton>
        </div>
        {retrievalIndex ? (
          <div
            className={`global-search-diagnostics${retrieval?.degraded && !semanticDisabled ? ' degraded' : ''}`}
            title={retrieval?.reasons.join('\n') || retrievalIndex.lastError || undefined}
          >
            <span>
              <strong>{retrieval ? `${globalSearchModeLabel(retrieval.modeUsed)}${retrieval.reranked ? ' · 已重排' : ''}` : searchIndexStatusLabel(retrievalIndex.status, semanticDisabled, globalSearchIndex?.counts.embeddings ?? 0)}</strong>
              <small>
                {semanticDisabled
                  ? '仅全文检索'
                  : retrievalIndex.status === 'degraded' && !(globalSearchIndex?.counts.embeddings)
                    ? '已使用全文检索'
                    : retrievalIndex.pendingCount
                      ? `${retrievalIndex.pendingCount} 个分块待处理`
                      : globalSearchIndex
                        ? `${globalSearchIndex.counts.embeddings} 个模型向量`
                        : searchIndexStatusLabel(retrievalIndex.status, semanticDisabled, globalSearchIndex?.counts.embeddings ?? 0)}
              </small>
              {retrieval?.degraded && retrieval.reasons[0] ? (
                <small className="global-search-diagnostic-reason">{retrieval.reasons[0]}</small>
              ) : null}
            </span>
            {retrieval ? <small>{Math.round(retrieval.timingMs.total)} ms</small> : null}
          </div>
        ) : null}
        {hasGlobalSearchShortcuts ? (
          <div className="global-search-shortcuts">
            {globalSearchSaved.length > 0 ? (
              <section className="global-search-shortcut-group" aria-label="保存搜索">
                <span>保存</span>
                {globalSearchSaved.slice(0, 4).map((item) => (
                  <div className="global-search-saved-chip" key={item.id}>
                    <NativeButton
                      className="global-search-chip"
                      type="button"
                      title={item.query}
                      onClick={() => onGlobalSearchQueryChange(item.query)}
                    >
                      {item.name}
                    </NativeButton>
                    <NativeButton
                      className="global-search-chip-remove"
                      type="button"
                      title="删除保存条件"
                      aria-label={`删除保存条件 ${item.name}`}
                      onClick={() => onRemoveSavedGlobalSearch(item.id)}
                    >
                      <X size={12} />
                    </NativeButton>
                  </div>
                ))}
              </section>
            ) : null}
            {globalSearchRecent.length > 0 ? (
              <section className="global-search-shortcut-group" aria-label="最近搜索">
                <span>最近搜索</span>
                {globalSearchRecent.slice(0, 4).map((item) => (
                  <NativeButton
                    className="global-search-chip"
                    type="button"
                    key={item}
                    title={item}
                    onClick={() => onGlobalSearchQueryChange(item)}
                  >
                    {item}
                  </NativeButton>
                ))}
              </section>
            ) : null}
          </div>
        ) : null}
        {!globalSearchQuery.trim() && pinnedMaterialGroups.length ? (
          <section className="recent-open-group" aria-label="置顶">
            <span>置顶</span>
            {pinnedMaterialGroups.map((group) => (
              <div className="pinned-open-row" key={group.id}>
                <NativeButton
                  className="recent-open-row"
                  type="button"
                  aria-label={`置顶：${group.name}`}
                  data-pinned-group-id={group.id}
                  title={`${group.name} · ${group.itemCount} 条素材`}
                  onClick={() => onOpenPinnedGroup(group.id)}
                >
                  <Pin size={15} />
                  <span>
                    <strong>{group.name}</strong>
                    <small>{`${group.itemCount} 条素材`}</small>
                  </span>
                </NativeButton>
                <NativeButton
                  className="pinned-open-unpin"
                  type="button"
                  title="取消置顶"
                  aria-label={`取消置顶 ${group.name}`}
                  onClick={() => onUnpinPinnedGroup(group.id)}
                >
                  <X size={12} />
                </NativeButton>
              </div>
            ))}
          </section>
        ) : null}
        {!globalSearchQuery.trim() && visibleRecentOpenEntries.length ? (
          <section className="recent-open-group" aria-label="最近打开">
            <span>最近打开</span>
            {visibleRecentOpenEntries.slice(0, 5).map((entry) => (
              <NativeButton
                className="recent-open-row"
                type="button"
                key={entry.id}
                aria-label={`最近打开：${entry.title}`}
                data-recent-open-type={entry.kind}
                title={entry.subtitle ? `${entry.title} · ${entry.subtitle}` : entry.title}
                onClick={() => onOpenRecentEntry(entry)}
              >
                {entry.kind === 'global_search'
                  ? <Command size={15} />
                  : workspaceModuleIcon(entry.module ?? (entry.kind === 'material_group' ? 'materials' : 'generator'), 'compact')}
                <span>
                  <strong>{entry.title}</strong>
                  <small>{entry.subtitle ?? (entry.module ? workspaceModuleLabel(entry.module) : '最近打开')}</small>
                </span>
              </NativeButton>
            ))}
          </section>
        ) : null}
        {globalSearchQuery.trim() ? (
          <div className="global-search-results" aria-live="polite">
            {globalSearchBusy ? <span className="global-search-status">搜索中</span> : null}
            {!globalSearchBusy && globalSearchResult?.total === 0 ? (
              <span className="global-search-status">无匹配结果</span>
            ) : null}
            {!globalSearchBusy && visibleGlobalSearchGroups.map((group) => (
              <section className="global-search-group" key={group.kind}>
                <div className="global-search-group-title">
                  <span>{group.label}</span>
                  <small>{group.count}</small>
                </div>
                {group.items.map((item) => (
                  <NativeButton
                    className="global-search-row"
                    type="button"
                    key={item.id}
                    title={item.kind === 'material' ? `打开素材：${item.title}` : `打开${item.sourceLabel || group.label}`}
                    onClick={() => onOpenGlobalSearchResult(item)}
                  >
                    {globalSearchIcon(item.kind)}
                    <span className="global-search-row-main">
                      <strong>{item.title}</strong>
                      <small>{item.subtitle || item.sourceLabel}</small>
                      {item.snippet ? <em>{item.snippet}</em> : null}
                      {item.evidence?.text && item.evidence.text !== item.snippet ? (
                        <em className="global-search-evidence">
                          {item.evidence.heading ? `${item.evidence.heading} · ` : ''}{item.evidence.text}
                        </em>
                      ) : null}
                    </span>
                    <ArrowRight size={14} />
                  </NativeButton>
                ))}
              </section>
            ))}
          </div>
        ) : null}
      </div>
      <div className="module-nav-group">
        <span>工作区</span>
        {primarySidebarModules.map((module) => moduleNavRow(module))}
      </div>
      {moreSidebarModules.length ? (
        <div className="module-nav-group module-nav-more-group">
          <NativeButton
            className="module-nav-more-toggle"
            type="button"
            aria-expanded={moreGroupExpanded}
            // 中文注释：折叠时列表不在 DOM，aria-controls 指向不存在的 id 会触发 axe 违规——仅展开时输出。
            aria-controls={moreGroupExpanded ? 'module-nav-more-list' : undefined}
            aria-label={moreGroupExpanded ? '折叠更多工作区' : '展开更多工作区'}
            onClick={() => setMoreGroupState({ activeModule, expanded: !moreGroupExpanded })}
          >
            <ChevronRight size={13} className="module-nav-more-chevron" aria-hidden="true" />
            <span>更多</span>
            {!moreGroupExpanded && memoryDueCount ? <small>{memoryDueCount} 待复习</small> : null}
          </NativeButton>
          {moreGroupExpanded ? (
            <div id="module-nav-more-list" className="module-nav-more-list">
              {moreSidebarModules.map((module) => moduleNavRow(module))}
            </div>
          ) : null}
        </div>
      ) : null}
    </nav>
  )

  function moduleNavRow(module: WorkspaceModule) {
    return (
      <NativeButton
        className={`${moduleRowClass(effectiveActiveModule, module)} module-nav-${module}`}
        type="button"
        aria-label={`打开工作区：${workspaceModuleLabel(module)}`}
        aria-current={effectiveActiveModule === module ? 'page' : undefined}
        data-workspace-module={module}
        key={module}
        onFocus={() => void preloadWorkspaceModule(module)}
        onMouseEnter={() => void preloadWorkspaceModule(module)}
        onClick={
          () => onOpenModule(module)}
      >
        {workspaceModuleIcon(module)}
        <strong>{workspaceModuleLabel(module)}</strong>
        <small>{workspaceModuleDescription(module, moduleMetrics)}</small>
      </NativeButton>
    )
  }
}

export type WorkspaceSystemButtonProps = {
  busy: boolean
  triggerRef: Ref<HTMLButtonElement>
  onOpen: () => void
  onPreload?: () => void
}

export function WorkspaceSystemButton({
  busy,
  triggerRef,
  onOpen,
  onPreload,
}: WorkspaceSystemButtonProps) {
  return (
    <div className="sidebar-system-launcher">
      <NativeButton
        className="native-action-button sidebar-system-button"
        ref={triggerRef}
        type="button"
        title="打开设置"
        aria-label="打开设置"
        onClick={onOpen}
        onFocus={onPreload}
        onPointerEnter={onPreload}
        disabled={busy}
      >
        <Settings size={20} />
        <span>设置</span>
      </NativeButton>
    </div>
  )
}
