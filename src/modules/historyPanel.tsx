import { Copy, Download, Maximize2, Pin, RefreshCw, Settings, Sparkles, Trash2 } from 'lucide-react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import {
  historyFavorite,
  type GenerationHistory,
  type HistorySortMode,
  type MaterialGroup,
} from './appSupport'
import {
  NativeButton,
  NativeEmptyState,
  NativeMenu,
  NativeSearchField,
  NativeTextField
} from '../ui/native'
import { WorkspaceIcon, WorkspacePageOverview } from './workspaceIdentity'

export type HistoryPanelVirtualWindow = {
  enabled: boolean
  before: number
  after: number
  containerRef: RefObject<HTMLDivElement | null>
}

export type HistoryPanelProps = {
  groups: MaterialGroup[]
  histories: GenerationHistory[]
  visibleHistories: GenerationHistory[]
  favoriteHistoryIds: Set<number>
  virtualWindow: HistoryPanelVirtualWindow
  totalCount?: number
  searchTerm: string
  groupFilter: string
  dateFilter: string
  sortMode: HistorySortMode
  favoriteOnly: boolean
  hasMore: boolean
  loadingMore: boolean
  nextPageSize: number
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
}

export function HistoryPanel({
  groups,
  histories,
  visibleHistories,
  favoriteHistoryIds,
  virtualWindow,
  totalCount,
  searchTerm,
  groupFilter,
  dateFilter,
  sortMode,
  favoriteOnly,
  hasMore,
  loadingMore,
  nextPageSize,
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
  onCopyHistory,
  onExportHistory,
  onDeleteHistory,
  onLoadMore,
  onOpenGenerator,
}: HistoryPanelProps) {
  const {
    enabled: virtualEnabled,
    before: virtualBefore,
    after: virtualAfter,
    containerRef: historyContainerRef,
  } = virtualWindow
  const hasActiveFilter = Boolean(searchTerm || dateFilter || favoriteOnly || groupFilter !== 'current')
  const isFirstRun = !hasActiveFilter && (totalCount ?? histories.length) === 0

  function openHistoryFromKeyboard(event: ReactKeyboardEvent<HTMLElement>, entry: GenerationHistory) {
    if (event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    void onOpenHistory(entry)
  }

  return (
    <div className="tab-page history-page workspace-module-page history-workspace-page">
      <WorkspacePageOverview
        module="history"
        eyebrow="活动记录"
        title="生成历史"
        description={`${totalCount ?? histories.length} 条记录 · 可回放规则、复制或导出结果`}
        actions={isFirstRun ? null : (
          <div className="button-row">
            <NativeButton
              className="native-action-button"
              type="button"
              onClick={onExportFiltered}
              disabled={!histories.length}
            >
              <Download size={16} />
              <span>导出筛选结果</span>
            </NativeButton>
            <NativeButton
              className="native-icon-action danger"
              title="清空历史"
              onClick={onClearHistory}
              disabled={!histories.length}
            >
              <Trash2 size={17} />
            </NativeButton>
          </div>
        )}
        summary={{
          ariaLabel: '历史摘要',
          className: 'history-summary-strip',
          items: [
            { label: '当前结果', value: histories.length },
            { label: '全部记录', value: totalCount ?? histories.length },
            { label: '收藏记录', value: favoriteHistoryIds.size, tone: favoriteHistoryIds.size ? 'warning' : 'neutral' },
            { label: '列表模式', value: virtualEnabled ? '高性能' : '标准' },
          ],
        }}
      />
      {isFirstRun ? (
        <section className="history-onboarding" aria-label="开始使用生成历史">
          <NativeEmptyState
            icon={<WorkspaceIcon module="history" size="empty" />}
            title="生成第一条可回放记录"
            description="每次生成都会自动保存规则与结果。之后可以一键复用、收藏、复制或导出，不必重新配置。"
            action={(
              <div className="empty-guide-actions">
                <NativeButton className="native-action-button primary" type="button" onClick={onOpenGenerator}>
                  <Sparkles size={16} />
                  <span>去生成第一批内容</span>
                </NativeButton>
              </div>
            )}
          />
        </section>
      ) : (
        <>
          <div className="history-tools">
        <NativeSearchField
          fieldClassName="search-box"
          value={searchTerm}
          onChange={
            (event) => onSearchTermChange(event.target.value)}
          placeholder="搜索历史"
        />
        <NativeMenu
          className="filter-select"
          value={groupFilter}
          onChange={
            (event) => onGroupFilterChange(event.target.value)}
          title="历史来源"
        >
          <option value="current">当前素材库</option>
          <option value="all">全部来源</option>
          <option value="mixed">混合素材库</option>
          {groups.map(
            (group) => (
            <option value={`group:${group.id}`} key={group.id}>
              {group.name}
            </option>
          ))}
        </NativeMenu>
        <NativeTextField
          className="filter-select"
          type="date"
          value={dateFilter}
          onChange={
            (event) => onDateFilterChange(event.target.value)}
          title="按日期筛选"
        />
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
        <label className="native-toggle compact-toggle">
          <NativeTextField
            type="checkbox"
            checked={favoriteOnly}
            onChange={
              (event) => onFavoriteOnlyChange(event.target.checked)}
          />
          <span>收藏</span>
        </label>
          </div>
          <div
            className={virtualEnabled ? 'history-list virtualized' : 'history-list'}
            ref={historyContainerRef}
            tabIndex={0}
            aria-label="历史记录列表"
          >
        {virtualBefore ? <div className="list-virtual-spacer" style={{ height: virtualBefore }} /> : null}
        {histories.length ? (
          visibleHistories.map(
            (entry) => {
            const isFavorite = historyFavorite(entry, favoriteHistoryIds)

            return (
              <article
                className={isFavorite ? 'history-row ambient-history-row favorite' : 'history-row ambient-history-row'}
                key={entry.id}
                tabIndex={0}
                onKeyDown={
                  (event) => openHistoryFromKeyboard(event, entry)}
              >
                <div className="history-row-main">
                  <div className="history-row-heading">
                    <WorkspaceIcon module="history" size="compact" />
                    <div>
                      <strong>{entry.resultName || entry.sourceLabel || entry.groupName || '未知来源'}</strong>
                      <span>
                        {entry.resultSet ? '结果集 · ' : ''}
                        {entry.createdAt} · {entry.countRequested} 条 · {entry.allowRepeat ? '可重复' : '不重复'}
                        {entry.hasMedia ? ' · 图文' : ''} · 预览{' '}
                        {Math.min(entry.resultLength, entry.resultPreview.length)} / {entry.resultLength} 字符
                      </span>
                    </div>
                  </div>
                  <pre>{entry.resultPreview}</pre>
                  <div className="button-row">
                    <NativeButton
                      className={isFavorite ? 'native-icon-action primary' : 'native-icon-action'}
                      title={isFavorite ? '取消收藏' : '收藏历史'}
                      onClick={
                        () => void onToggleFavorite(entry)}
                    >
                      <Pin size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="应用这次历史的生成规则" onClick={
                      () => void onApplyRule(entry)}>
                      <Settings size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="查看完整结果" onClick={
                      () => void onOpenHistory(entry)}>
                      <Maximize2 size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="复制" onClick={
                      () => void onCopyHistory(entry)}>
                      <Copy size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="导出" onClick={
                      () => void onExportHistory(entry)}>
                      <Download size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action danger" title="删除" onClick={
                      () => void onDeleteHistory(entry)}>
                      <Trash2 size={17} />
                    </NativeButton>
                  </div>
                </div>
              </article>
            )
          })
        ) : (
          <NativeEmptyState
            className="native-empty-state"
            icon={<WorkspaceIcon module="history" size="empty" />}
            title="没有匹配的历史"
            description={hasActiveFilter ? '可以重置筛选条件查看完整历史。' : '生成结果后，这里会保留可复用的历史记录。'}
            action={hasActiveFilter ? (
              <NativeButton
                className="native-action-button"
                type="button"
                onClick={
                  () => {
                  onSearchTermChange('')
                  onDateFilterChange('')
                  onFavoriteOnlyChange(false)
                  onGroupFilterChange('current')
                }}
              >
                <RefreshCw size={16} />
                <span>重置筛选</span>
              </NativeButton>
            ) : null}
          />
        )}
        {virtualAfter ? <div className="list-virtual-spacer" style={{ height: virtualAfter }} /> : null}
        {hasMore ? (
          <NativeButton className="load-more-button" onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore ? '加载中' : `继续加载 ${nextPageSize} 条`}
          </NativeButton>
        ) : null}
          </div>
        </>
      )}
    </div>
  )
}
