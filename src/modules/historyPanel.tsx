import { RefreshCw } from 'lucide-react'
import { lazy, memo, Suspense, useCallback, useMemo, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { DisplayMarkdownConfig } from '../displayEngine'
import { runUiAction } from '../ui/asyncAction'
import { moveNativeMenuFocus } from '../ui/nativeMenuItems'
import {
  historyCardTitle,
  historyFavorite,
  historyListFormattedPreview,
  previewNeedsRichMarkdown,
  type GenerationHistory,
  type HistorySortMode,
  type MaterialGroup,
} from './appSupport'
import { HISTORY_VIRTUAL_ROW_HEIGHT, HISTORY_VIRTUAL_THRESHOLD, IMPORT_REPORT_OVERSCAN } from './appRuntimeConstants'
import { VirtualFixedList } from './VirtualFixedList'
import { useMobileTabBarLayout } from './useAppEnvironment'
import {
  NativeButton,
  BufferedSearchField,
  NativeEmptyState,
  NativeMenu,
  NativeCheckbox, NativeTextField
} from '../ui/native'
import { DialogPortal, NativeDialog } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import closeAsset from '../assets/generator/close.svg'
import fileAsset from '../assets/generator/file-text.svg'
import historyAsset from '../assets/generator/history.svg'
import '../styles/apple-generator-actions.css'
import { formatDisplayDateTime, type DisplayClockDriver } from './displayDateTime'
import { WorkspaceIcon, WorkspaceModuleLoading, WorkspacePageOverview } from './workspaceIdentity'

const LazyMarkdownDisplay = lazy(() =>
  import('../MarkdownDisplay').then((module) => ({ default: module.MarkdownDisplay })),
)

const HISTORY_LIST_MARKDOWN_CONFIG: DisplayMarkdownConfig = {
  highlightCode: false,
  showCodeHeader: false,
  showLineNumbers: false,
  renderMermaid: false,
}

export type HistoryPanelProps = {
  clockDriver?: DisplayClockDriver
  groups: MaterialGroup[]
  histories: GenerationHistory[]
  favoriteHistoryIds: Set<number>
  totalCount?: number
  searchTerm: string
  groupFilter: string
  dateFilter: string
  sortMode: HistorySortMode
  favoriteOnly: boolean
  hasMore: boolean
  loadingMore: boolean
  nextPageSize: number
  markdownConfig?: DisplayMarkdownConfig
  onSearchTermChange: (value: string) => void
  onGroupFilterChange: (value: string) => void
  onDateFilterChange: (value: string) => void
  onSortModeChange: (value: HistorySortMode) => void
  onFavoriteOnlyChange: (value: boolean) => void
  onExportFiltered: () => void
  onClearHistory: () => void
  onToggleFavorite: (entry: GenerationHistory) => void | Promise<void>
  onApplyRule: (entry: GenerationHistory) => void | Promise<void>
  onOpenHistory: (entry: GenerationHistory) => void | Promise<void>
  onCopyHistory: (entry: GenerationHistory) => void | Promise<void>
  onExportHistory: (entry: GenerationHistory) => void | Promise<void>
  onDeleteHistory: (entry: GenerationHistory) => void | Promise<void>
  onLoadMore: () => void | Promise<void>
  onOpenGenerator: () => void
  catalogLoading?: boolean
}

type HistoryListRowProps = {
  clockDriver?: DisplayClockDriver
  entry: GenerationHistory
  isFavorite: boolean
  markdownConfig?: DisplayMarkdownConfig
  onOpenHistory: (entry: GenerationHistory) => void | Promise<void>
  onToggleFavorite: (entry: GenerationHistory) => void | Promise<void>
  onOpenContextMenu: (entry: GenerationHistory, x: number, y: number, trigger: HTMLElement) => void
}

const HistoryListRow = memo(function HistoryListRow({
  clockDriver,
  entry,
  isFavorite,
  markdownConfig,
  onOpenHistory,
  onToggleFavorite,
  onOpenContextMenu,
}: HistoryListRowProps) {
  const previewSource = useMemo(
    () => historyListFormattedPreview(entry.resultPreview, entry.resultLength),
    [entry.resultLength, entry.resultPreview],
  )
  const previewConfig = useMemo<DisplayMarkdownConfig>(() => ({
    ...HISTORY_LIST_MARKDOWN_CONFIG,
    ...markdownConfig,
    highlightCode: false,
    showCodeHeader: false,
    showLineNumbers: false,
    renderMermaid: false,
  }), [markdownConfig])
  const title = historyCardTitle(entry)
  const richPreview = previewNeedsRichMarkdown(previewSource)

  function openFromKeyboard(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const bounds = event.currentTarget.getBoundingClientRect()
      onOpenContextMenu(entry, bounds.left + Math.min(bounds.width, 240), bounds.top + 44, event.currentTarget)
      return
    }
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    runUiAction(() => onOpenHistory(entry))
  }

  return (
    <article
      className={isFavorite ? 'history-row ambient-history-row favorite' : 'history-row ambient-history-row'}
      data-history-id={entry.id}
      tabIndex={0}
      title={`${title} · 点击查看详情`}
      aria-label={`查看历史详情：${title}`}
      onContextMenu={(event) => {
        event.preventDefault()
        onOpenContextMenu(entry, event.clientX, event.clientY, event.currentTarget)
      }}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('.button-row')) return
        runUiAction(() => onOpenHistory(entry))
      }}
      onKeyDown={openFromKeyboard}
    >
      <div className="history-row-main">
        <div className="history-row-heading">
          <NativeAssetIcon asset={historyAsset} size={24} />
          <div>
            <strong>{title}</strong>
            <span>
              {entry.resultSet ? '结果集 · ' : ''}
              {formatDisplayDateTime(entry.createdAt, clockDriver)} · {entry.countRequested} 条 · {entry.allowRepeat ? '可重复' : '不重复'}
              {entry.hasMedia ? ' · 图文' : ''} · 预览{' '}
              {Math.min(entry.resultLength, entry.resultPreview.length)} / {entry.resultLength} 字符
            </span>
          </div>
        </div>
        <div className="history-formatted-preview" aria-hidden="true" inert>
          {richPreview ? (
            <Suspense fallback={<div className="history-formatted-preview-loading">正在整理预览…</div>}>
              <LazyMarkdownDisplay source={previewSource} config={previewConfig} />
            </Suspense>
          ) : (
            <div className="history-formatted-preview-plain">{previewSource}</div>
          )}
        </div>
        <div className="button-row" onClick={(event) => event.stopPropagation()}>
          <NativeButton
            className="native-action-button"
            aria-pressed={isFavorite}
            title={isFavorite ? '取消收藏' : '收藏历史'}
            onClick={() => runUiAction(() => onToggleFavorite(entry))}
          >
            {isFavorite ? '取消收藏' : '收藏'}
          </NativeButton>
          <NativeButton className="native-action-button" title="查看详情" onClick={() => runUiAction(() => onOpenHistory(entry))}>
            查看详情
          </NativeButton>
          <NativeButton className="native-action-button" title="更多历史操作" onClick={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect()
            onOpenContextMenu(entry, bounds.right - 8, bounds.bottom + 4, event.currentTarget)
          }}>
            更多
          </NativeButton>
        </div>
      </div>
    </article>
  )
})

export function HistoryPanel({
  clockDriver,
  groups,
  histories,
  favoriteHistoryIds,
  totalCount,
  searchTerm,
  groupFilter,
  dateFilter,
  sortMode,
  favoriteOnly,
  hasMore,
  loadingMore,
  nextPageSize,
  markdownConfig,
  onSearchTermChange,
  onGroupFilterChange,
  onDateFilterChange,
  onSortModeChange,
  onFavoriteOnlyChange,
  onExportFiltered,
  onClearHistory,
  onToggleFavorite,
  onApplyRule,
  onOpenHistory,
  onExportHistory,
  onDeleteHistory,
  onLoadMore,
  onOpenGenerator,
  catalogLoading = false,
}: HistoryPanelProps) {
  const compact = useMobileTabBarLayout()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const hasExtraFilter = Boolean(dateFilter || favoriteOnly || groupFilter !== 'all')
  const hasActiveFilter = Boolean(searchTerm || hasExtraFilter)
  const isFirstRun = !catalogLoading && !hasActiveFilter && (totalCount ?? histories.length) === 0
  const [contextMenu, setContextMenu] = useState<{ entry: GenerationHistory; x: number; y: number } | null>(null)

  const openContextMenu = useCallback((entry: GenerationHistory, x: number, y: number, trigger: HTMLElement) => {
    trigger.focus({ preventScroll: true })
    setContextMenu({ entry, x, y })
  }, [])

  function runContextAction(action: (entry: GenerationHistory) => void | Promise<void>) {
    if (!contextMenu) return
    const entry = contextMenu.entry
    setContextMenu(null)
    runUiAction(() => action(entry))
  }

  return (
    <div className="tab-page history-page workspace-module-page history-workspace-page">
      <WorkspacePageOverview
        module="history"
        title="生成历史"
        description={isFirstRun ? undefined : `${totalCount ?? histories.length} 条记录`}
        actions={isFirstRun ? null : (
          <div className="button-row">
            <NativeButton
              className="native-action-button"
              type="button"
              onClick={onExportFiltered}
              disabled={!histories.length}
            >
              <span>导出筛选结果</span>
            </NativeButton>
            <NativeButton
              className="native-action-button danger"
              title="清理历史"
              onClick={onClearHistory}
              disabled={!histories.length}
            >
              清理
            </NativeButton>
          </div>
        )}
      />
      {isFirstRun ? (
        <section className="history-onboarding" aria-label="开始使用生成历史">
          <NativeEmptyState
            icon={<NativeAssetIcon asset={fileAsset} size={24} />}
            title="生成第一条可回放记录"
            description="生成后自动保存规则和结果，方便下次复用。"
            action={(
              <div className="empty-guide-actions">
                <NativeButton className="native-action-button primary" type="button" onClick={onOpenGenerator}>
                  <span>去生成第一批内容</span>
                </NativeButton>
              </div>
            )}
          />
        </section>
      ) : (
        <>
          <div className="history-tools">
            <div className="history-filter-field history-filter-search">
              {!compact ? <span>搜索</span> : null}
              <BufferedSearchField
                fieldClassName="search-box"
                value={searchTerm}
                onValueChange={onSearchTermChange}
                aria-label="搜索历史"
                placeholder="搜索历史"
              />
            </div>
            {/* 手机首屏保留搜索，收起时提示仍在生效的筛选和排序。 */}
            {compact ? (
              <NativeButton className="native-action-button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
                {filtersOpen ? '收起筛选' : hasExtraFilter ? '已筛选' : sortMode !== 'newest' ? '已排序' : '筛选'}
              </NativeButton>
            ) : null}
            {!compact || filtersOpen ? <>
        <label className="history-filter-field"><span>来源</span>
        <NativeMenu
          className="filter-select"
          value={groupFilter}
          onChange={
            (event) => onGroupFilterChange(event.target.value)}
          title="历史来源"
        >
          <option value="all">全部来源</option>
          <option value="current">当前素材库</option>
          <option value="mixed">混合素材库</option>
          {groups.map(
            (group) => (
            <option value={`group:${group.id}`} key={group.id}>
              {group.name}
            </option>
          ))}
        </NativeMenu>
        </label>
        <label className="history-filter-field">
          <span>日期</span>
          <NativeTextField
            className="filter-select"
            type="date"
            lang="zh-CN"
            value={dateFilter}
            onChange={
              (event) => onDateFilterChange(event.target.value)}
            aria-label="按日期筛选"
            title="按日期筛选"
          />
        </label>
        <label className="history-filter-field"><span>排序</span>
        <NativeMenu
          className="filter-select"
          value={sortMode}
          onChange={
            (event) => onSortModeChange(event.target.value as HistorySortMode)}
          title="历史排序"
        >
          <option value="newest">最新优先</option>
          <option value="oldest">最早优先</option>
          <option value="count_desc">数量最多</option>
          <option value="length_desc">内容最长</option>
        </NativeMenu>
        </label>
        <NativeCheckbox
          rootClassName="native-toggle compact-toggle"
          label="收藏"
            checked={favoriteOnly}
            onChange={
              (event) => onFavoriteOnlyChange(event.target.checked)}
        />
            </> : null}
          </div>
          {/* 中文注释：R3——滚动窗口 state 收敛进 VirtualFixedList，滚动只重渲染列表容器组件 */}
          <VirtualFixedList
            items={histories}
            threshold={HISTORY_VIRTUAL_THRESHOLD}
            rowHeight={HISTORY_VIRTUAL_ROW_HEIGHT}
            overscan={IMPORT_REPORT_OVERSCAN}
            className="history-list"
            containerProps={{ role: 'region', tabIndex: 0, 'aria-label': '历史记录列表', style: { '--history-row-height': `${HISTORY_VIRTUAL_ROW_HEIGHT}px` } as CSSProperties }}
            renderRow={
              (entry) => (
              <HistoryListRow
                key={entry.id}
                clockDriver={clockDriver}
                entry={entry}
                isFavorite={historyFavorite(entry, favoriteHistoryIds)}
                markdownConfig={markdownConfig}
                onOpenHistory={onOpenHistory}
                onToggleFavorite={onToggleFavorite}
                onOpenContextMenu={openContextMenu}
              />
            )}
            emptyState={catalogLoading ? (
              <WorkspaceModuleLoading module="history" />
            ) : (
          <NativeEmptyState
            className="native-empty-state"
            icon={<WorkspaceIcon module="history" size="empty" />}
            title="没有匹配的历史"
            action={hasActiveFilter ? (
              <NativeButton
                className="native-action-button"
                type="button"
                onClick={
                  () => {
                  onSearchTermChange('')
                  onDateFilterChange('')
                  onFavoriteOnlyChange(false)
                  onGroupFilterChange('all')
                }}
              >
                <RefreshCw size={16} />
                <span>重置筛选</span>
              </NativeButton>
            ) : null}
          />
        )}
            footer={hasMore ? (
          <NativeButton className="load-more-button" onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore ? '加载中' : `继续加载 ${nextPageSize} 条`}
          </NativeButton>
        ) : null}
          />
        </>
      )}
      {contextMenu ? <DialogPortal><NativeDialog className="generator-core-dialog history-operation-dialog" label="历史记录操作" title="历史记录操作" closeIcon={<NativeAssetIcon asset={closeAsset} size={18} />} onClose={() => setContextMenu(null)}>
        <div role="menu" aria-label="历史记录操作" onKeyDown={(event) => {
          if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
            || event.altKey || event.ctrlKey || event.metaKey) return
          if (moveNativeMenuFocus(event.currentTarget, event.key)) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}>
          <NativeButton role="menuitem" data-dialog-autofocus onClick={() => runContextAction(onOpenHistory)}>查看结果</NativeButton>
          <NativeButton role="menuitem" onClick={() => runContextAction(onApplyRule)}>复用规则</NativeButton>
          <NativeButton role="menuitem" onClick={() => runContextAction(onToggleFavorite)}>{historyFavorite(contextMenu.entry, favoriteHistoryIds) ? '取消收藏' : '收藏'}</NativeButton>
          <NativeButton role="menuitem" onClick={() => runContextAction(onExportHistory)}>导出</NativeButton>
          <NativeButton role="menuitem" onClick={() => runContextAction(onDeleteHistory)}>删除</NativeButton>
        </div>
      </NativeDialog></DialogPortal> : null}
    </div>
  )
}