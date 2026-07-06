import { ArrowRight, Brain, Command, History, ImagePlus, Layers, Quote, Save, Settings, Shuffle, Tags, Upload, X } from 'lucide-react'
import type { Ref } from 'react'
import { NativeButton, NativeSearchField } from '../ui/native'
import type { GlobalSearchKind, GlobalSearchResponse, GlobalSearchResult, SavedGlobalSearch } from './globalSearchTypes'
import { normalizeWorkspaceModuleOrder, workspaceModuleLabel, type RecentOpenEntry } from './userExperience'

export type WorkspaceModule = 'generator' | 'history' | 'memory' | 'materials' | 'backgrounds' | 'imports'

export type WorkspaceNavigationProps = {
  activeModule: WorkspaceModule
  randomCandidateSummary: string
  historyTotal: number
  memoryDueCount: number
  materialTotalCount: number
  moduleOrder: WorkspaceModule[]
  backgroundTotalCount: number
  runningImportCount: number
  recentOpenEntries: RecentOpenEntry[]
  globalSearchBusy: boolean
  globalSearchQuery: string
  globalSearchResult: GlobalSearchResponse | null
  globalSearchRecent: string[]
  globalSearchSaved: SavedGlobalSearch[]
  globalSearchInputRef?: Ref<HTMLInputElement>
  onOpenModule: (module: WorkspaceModule) => void
  onOpenRecentEntry: (entry: RecentOpenEntry) => void
  onGlobalSearchQueryChange: (value: string) => void
  onSaveGlobalSearch: () => void
  onRemoveSavedGlobalSearch: (id: string) => void
  onOpenGlobalSearchResult: (result: GlobalSearchResult) => void
}

// 中文注释：是什么：moduleRowClass 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 moduleRowClass 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

function workspaceModuleIcon(module: WorkspaceModule, size = 20) {
  if (module === 'generator') return <Shuffle size={size} />
  if (module === 'history') return <History size={size} />
  if (module === 'memory') return <Brain size={size} />
  if (module === 'materials') return <Layers size={size} />
  if (module === 'backgrounds') return <ImagePlus size={size} />
  return <Upload size={size} />
}

// 中文注释：是什么：WorkspaceNavigation 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function WorkspaceNavigation({
  activeModule,
  randomCandidateSummary,
  historyTotal,
  memoryDueCount,
  materialTotalCount,
  moduleOrder,
  backgroundTotalCount,
  runningImportCount,
  recentOpenEntries,
  globalSearchBusy,
  globalSearchQuery,
  globalSearchResult,
  globalSearchRecent,
  globalSearchSaved,
  globalSearchInputRef,
  onOpenModule,
  onOpenRecentEntry,
  onGlobalSearchQueryChange,
  onSaveGlobalSearch,
  onRemoveSavedGlobalSearch,
  onOpenGlobalSearchResult,
}: WorkspaceNavigationProps) {
  const visibleGlobalSearchGroups = globalSearchResult?.groups.filter((group) => group.count > 0) ?? []
  const hasGlobalSearchShortcuts = !globalSearchQuery.trim() && (globalSearchRecent.length > 0 || globalSearchSaved.length > 0)
  const normalizedModuleOrder = normalizeWorkspaceModuleOrder(moduleOrder)
  const moduleDescriptions: Record<WorkspaceModule, string> = {
    generator: randomCandidateSummary,
    history: `${historyTotal} 条`,
    memory: `${memoryDueCount} 待复习`,
    materials: `${materialTotalCount} 条素材`,
    backgrounds: `${backgroundTotalCount} 张背景`,
    imports: `活动 ${runningImportCount}`,
  }

  return (
    <nav className="workspace-module-nav" aria-label="工作区模块">
      <div className="global-search-panel" aria-label="全局搜索">
        <div className="global-search-field-row">
          <NativeSearchField
            aria-label="全局搜索"
            ref={globalSearchInputRef}
            value={globalSearchQuery}
            onChange={(event) => onGlobalSearchQueryChange(event.target.value)}
            placeholder="搜索 / tag:xxx type:image"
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
        {hasGlobalSearchShortcuts ? (
          <div className="global-search-shortcuts">
            {globalSearchSaved.length > 0 ? (
              <section className="global-search-shortcut-group" aria-label="保存搜索">
                <span>保存</span>
                {globalSearchSaved.map((item) => (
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
                <span>最近</span>
                {globalSearchRecent.map((item) => (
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
        {!globalSearchQuery.trim() && recentOpenEntries.length ? (
          <section className="recent-open-group" aria-label="最近打开">
            <span>最近打开</span>
            {recentOpenEntries.map((entry) => (
              <NativeButton
                className="recent-open-row"
                type="button"
                key={entry.id}
                title={entry.subtitle ? `${entry.title} · ${entry.subtitle}` : entry.title}
                onClick={() => onOpenRecentEntry(entry)}
              >
                {entry.kind === 'global_search'
                  ? <Command size={15} />
                  : workspaceModuleIcon(entry.module ?? (entry.kind === 'material_group' ? 'materials' : 'generator'), 15)}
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
                    title={`打开${item.sourceLabel || group.label}`}
                    onClick={() => onOpenGlobalSearchResult(item)}
                  >
                    {globalSearchIcon(item.kind)}
                    <span className="global-search-row-main">
                      <strong>{item.title}</strong>
                      <small>{item.subtitle || item.sourceLabel}</small>
                      {item.snippet ? <em>{item.snippet}</em> : null}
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
        <span>模块</span>
        {normalizedModuleOrder.map((module) => (
          <NativeButton
            className={moduleRowClass(activeModule, module)}
            type="button"
            aria-current={activeModule === module ? 'page' : undefined}
            key={module}
            onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => onOpenModule(module)}
          >
            {workspaceModuleIcon(module)}
            <strong>{workspaceModuleLabel(module)}</strong>
            <small>{moduleDescriptions[module]}</small>
          </NativeButton>
        ))}
      </div>
    </nav>
  )
}

export type WorkspaceSystemButtonProps = {
  busy: boolean
  triggerRef: Ref<HTMLButtonElement>
  onOpen: () => void
}

// 中文注释：是什么：WorkspaceSystemButton 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function WorkspaceSystemButton({
  busy,
  triggerRef,
  onOpen,
}: WorkspaceSystemButtonProps) {
  return (
    <div className="sidebar-system-launcher">
      <NativeButton
        className="native-action-button sidebar-system-button"
        ref={triggerRef}
        type="button"
        title="MySQL 与运维设置"
        aria-label="打开 MySQL 与运维设置"
        onClick={onOpen}
        disabled={busy}
      >
        <Settings size={20} />
        <span>设置 / 运维</span>
      </NativeButton>
    </div>
  )
}
