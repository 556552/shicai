import { Command, Pin, RotateCcw, Save, X } from 'lucide-react'
import { useRef, useState, type CSSProperties, type Ref } from 'react'
import { BufferedSearchField, NativeButton, NativeMenu, NativePopover } from '../ui/native'
import { useReorderableList } from '../ui/useReorderableList'
import { ReorderHandle } from '../ui/ReorderHandle'
import generatorGlyph from '../assets/sidebar/generator.svg'
import materialsGlyph from '../assets/sidebar/materials.svg'
import historyGlyph from '../assets/sidebar/history.svg'
import memoryGlyph from '../assets/sidebar/memory.svg'
import examGlyph from '../assets/sidebar/exam.svg'
import competitionGlyph from '../assets/sidebar/competition.svg'
import knowledgeGlyph from '../assets/sidebar/knowledge.svg'
import baziGlyph from '../assets/sidebar/bazi.svg'
import recentSearchGlyph from '../assets/sidebar/recent-search.svg'
import settingsGlyph from '../assets/sidebar/settings.svg'
import chevronRightGlyph from '../assets/generator/chevron-right.svg'
import type {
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
  memoryDueCount: number | undefined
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
  onUnpinPinnedGroup: (groupId: number) => void | Promise<unknown>
  onReorderPinnedGroup?: (sourceId: number, targetId: number, position: 'before' | 'after') => Promise<boolean>
  pinnedGroupsDisabled?: boolean
  onGlobalSearchQueryChange: (value: string) => void
  onGlobalSearchModeChange: (mode: GlobalSearchMode) => void
  onRebuildGlobalSearchIndex: () => void | Promise<unknown>
  onSaveGlobalSearch: () => void
  onRemoveSavedGlobalSearch: (id: string) => void
  onOpenGlobalSearchResult: (result: GlobalSearchResult, trigger?: HTMLElement) => void
}

function moduleRowClass(activeModule: WorkspaceModule, module: WorkspaceModule) {
  return activeModule === module ? 'module-nav-row active' : 'module-nav-row'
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

const SIDEBAR_DESIGN_GLYPHS: Record<WorkspaceModule, string> = {
  generator: generatorGlyph, materials: materialsGlyph, history: historyGlyph, memory: memoryGlyph,
  exam: examGlyph, competition: competitionGlyph, knowledge: knowledgeGlyph, bazi: baziGlyph,
}

function sidebarGlyph(asset: string, className = '') {
  return <span className={`sidebar-design-glyph ${className}`} aria-hidden="true" style={{ '--sidebar-glyph': `url("${asset}")` } as CSSProperties} />
}

function workspaceModuleIcon(module: WorkspaceModule, size: WorkspaceIconSize = 'sidebar') {
  // 侧栏资源仍按已选 symbol 取图，颜色、徽章和字重继续由共享偏好组件管理。
  return <WorkspaceIcon module={module} size={size} glyphs={size === 'sidebar' ? SIDEBAR_DESIGN_GLYPHS : undefined} />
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
  onReorderPinnedGroup,
  pinnedGroupsDisabled = false,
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
  const hasGlobalSearchShortcuts = globalSearchRecent.length > 0 || globalSearchSaved.length > 0
  const [searchToolsOpen, setSearchToolsOpen] = useState(false)
  const pinnedNodes = pinnedMaterialGroups.map((group) => ({ key: String(group.id), parentKey: null }))
  const { rootRef: pinnedOrderRef, rowProps: pinnedRowProps, handleProps: pinnedHandleProps } = useReorderableList(pinnedNodes, onReorderPinnedGroup ? (source, target, position) => {
    void onReorderPinnedGroup(Number(source), Number(target), position)
  } : undefined, undefined, pinnedGroupsDisabled)
  const searchToolsButtonRef = useRef<HTMLButtonElement>(null)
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
      <div className="global-search-panel" role="group" aria-label="全局搜索">
        <div className="global-search-field-row">
          <BufferedSearchField
            aria-label="全局搜索"
            ref={globalSearchInputRef}
            value={globalSearchQuery}
            onValueChange={onGlobalSearchQueryChange}
            placeholder="搜索素材、历史、标签"
          />
        </div>
        <div className="global-search-control-row">
          <NativeMenu
            className="global-search-mode-control"
            aria-label="检索模式"
            value={globalSearchMode}
            onChange={(event) => onGlobalSearchModeChange(event.target.value as GlobalSearchMode)}
          >
            <option value="auto">自动</option>
            <option value="lexical">全文</option>
            <option value="semantic">语义</option>
            <option value="hybrid">混合</option>
          </NativeMenu>
          <div
            className="global-search-tools"
            onBlur={(event) => {
              // Safari 会让保存中禁用的手柄失焦；回到入口，保留浮层并继续支持向外移焦关闭。
              if (event.relatedTarget === null && event.target instanceof HTMLButtonElement && event.target.disabled) {
                searchToolsButtonRef.current?.focus({ preventScroll: true })
                return
              }
              if (!event.currentTarget.contains(event.relatedTarget)) setSearchToolsOpen(false)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !searchToolsOpen) return
              event.preventDefault()
              event.stopPropagation()
              setSearchToolsOpen(false)
              searchToolsButtonRef.current?.focus({ preventScroll: true })
            }}
          >
            <NativePopover
              open={searchToolsOpen}
              placement="bottom-end"
              className="global-search-history"
              aria-label="最近搜索与索引"
              anchor={(
                <NativeButton
                  className="global-search-icon-button global-search-history-button"
                  ref={searchToolsButtonRef}
                  type="button"
                  title="最近搜索与索引"
                  aria-label="最近搜索与索引"
                  aria-expanded={searchToolsOpen}
                  onClick={() => setSearchToolsOpen((open) => !open)}
                >
                  {sidebarGlyph(recentSearchGlyph)}
                </NativeButton>
              )}
            >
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
                            onClick={() => { onGlobalSearchQueryChange(item.query); setSearchToolsOpen(false) }}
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
                          onClick={() => { onGlobalSearchQueryChange(item); setSearchToolsOpen(false) }}
                        >
                          {item}
                        </NativeButton>
                      ))}
                    </section>
                  ) : null}
                </div>
              ) : <small className="global-search-status">暂无最近搜索</small>}
              {pinnedMaterialGroups.length ? (
                <div className="recent-open-group" role="group" aria-label="置顶" ref={pinnedOrderRef}>
                  <span>置顶</span>
                  {pinnedMaterialGroups.map((group, index) => (
                    <div className="pinned-open-row" key={group.id} {...pinnedRowProps(pinnedNodes[index])}>
                      <NativeButton
                        className="recent-open-row"
                        type="button"
                        aria-label={`置顶：${group.name}`}
                        data-pinned-group-id={group.id}
                        data-reorder-surface
                        title={`${group.name} · ${group.itemCount} 条素材`}
                        onClick={() => { onOpenPinnedGroup(group.id); setSearchToolsOpen(false) }}
                      >
                        <Pin size={15} />
                        <span>
                          <strong>{group.name}</strong>
                          <small>{`${group.itemCount} 条素材`}</small>
                        </span>
                      </NativeButton>
                      <span className="button-row">
                        {onReorderPinnedGroup ? <ReorderHandle label={`置顶素材库 ${group.name}`} {...pinnedHandleProps(pinnedNodes[index])} /> : null}
                        <NativeButton
                          className="pinned-open-unpin native-icon-action compact quiet"
                          type="button"
                          title="取消置顶"
                          aria-label={`取消置顶 ${group.name}`}
                          onClick={() => onUnpinPinnedGroup(group.id)}
                          disabled={pinnedGroupsDisabled}
                        >
                          <X size={12} />
                        </NativeButton>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {visibleRecentOpenEntries.length ? (
                <section className="recent-open-group" aria-label="最近打开">
                  <span>最近打开</span>
                  {visibleRecentOpenEntries.slice(0, 3).map((entry) => (
                    <NativeButton
                      className="recent-open-row"
                      type="button"
                      key={entry.id}
                      aria-label={`最近打开：${entry.title}`}
                      data-recent-open-type={entry.kind}
                      title={entry.subtitle ? `${entry.title} · ${entry.subtitle}` : entry.title}
                      onClick={() => { onOpenRecentEntry(entry); setSearchToolsOpen(false) }}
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
              <NativeButton
                className="global-search-save-button"
                type="button"
                title="保存搜索条件"
                aria-label="保存搜索条件"
                disabled={!globalSearchQuery.trim()}
                onClick={() => onSaveGlobalSearch()}
              >
                <Save size={15} />
                <span>保存当前搜索</span>
              </NativeButton>
              {/* 索引维护仍走原后台接口，收进搜索工具，不占常驻侧栏的导航空间。 */}
              <NativeButton
                className="global-search-rebuild-button"
                type="button"
                title="后台重建模型搜索索引"
                disabled={globalSearchRebuilding || !globalSearchIndex?.enabled}
                onClick={() => { void onRebuildGlobalSearchIndex(); setSearchToolsOpen(false) }}
              >
                <RotateCcw size={13} />
                <span>{globalSearchRebuilding ? '正在重建索引' : '重建搜索索引'}</span>
              </NativeButton>
            </NativePopover>
          </div>
        </div>
        <div className="global-search-context">
          {retrieval ? (
            <div
              className={`global-search-diagnostics${retrieval.degraded && !semanticDisabled ? ' degraded' : ''}`}
              title={retrieval.reasons.join('\n') || retrievalIndex?.lastError || undefined}
            >
              <span>
                <span>{`${globalSearchModeLabel(retrieval.modeUsed)}${retrieval.reranked ? ' · 已重排' : ''} · ${semanticDisabled ? '仅全文检索' : retrieval.degraded ? '已改用全文检索' : retrieval.modeUsed === 'lexical' ? '仅全文检索' : '已完成检索'}`}</span>
                {retrieval.degraded && retrieval.reasons[0] ? (
                  <small className="global-search-diagnostic-reason">{retrieval.reasons[0]}</small>
                ) : null}
              </span>
            </div>
          ) : retrievalIndex?.status === 'indexing' ? (
            <div className="global-search-diagnostics" title="后台正在建立搜索索引">
              <span>
                <strong>{searchIndexStatusLabel(retrievalIndex.status, semanticDisabled)}</strong>
                <small>不影响当前全文检索</small>
              </span>
            </div>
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
                      onClick={(event) => onOpenGlobalSearchResult(item, event.currentTarget)}
                    >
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
                    </NativeButton>
                  ))}
                </section>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="module-nav-group">
        <span>工作区</span>
        <div className="module-nav-primary-list">
          {primarySidebarModules.map((module) => moduleNavRow(module))}
        </div>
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
            {sidebarGlyph(chevronRightGlyph, 'module-nav-more-chevron')}
            <span>更多</span>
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
        aria-haspopup={module === 'generator' ? 'dialog' : undefined}
        data-workspace-module={module}
        key={module}
        onFocus={() => void preloadWorkspaceModule(module)}
        onMouseEnter={() => void preloadWorkspaceModule(module)}
        onClick={(event) => {
          if (module === 'generator') event.currentTarget.focus({ preventScroll: true })
          onOpenModule(module)
        }}
      >
        {workspaceModuleIcon(module)}
        <span className="module-nav-copy">
          <strong>{workspaceModuleLabel(module)}</strong>
          {/* 更多入口保留名称与完整可访问标签，只有主模块显示动态概览。 */}
          {workspaceSidebarPlacement(module) === 'primary' ? <small>{workspaceModuleDescription(module, moduleMetrics)}</small> : null}
        </span>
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
        {sidebarGlyph(settingsGlyph)}
        <span>设置</span>
      </NativeButton>
    </div>
  )
}
