import { Copy, Download, Maximize2, Pin, RefreshCw, Search, Settings, Trash2 } from 'lucide-react'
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
}

// 中文注释：是什么：HistoryPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
}: HistoryPanelProps) {
  const {
    enabled: virtualEnabled,
    before: virtualBefore,
    after: virtualAfter,
    containerRef: historyContainerRef,
  } = virtualWindow

  // 中文注释：是什么：openHistoryFromKeyboard 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 openHistoryFromKeyboard 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  function openHistoryFromKeyboard(event: ReactKeyboardEvent<HTMLElement>, entry: GenerationHistory) {
    if (event.target !== event.currentTarget) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    void onOpenHistory(entry)
  }

  return (
    <div className="tab-page history-page workspace-module-page history-workspace-page">
      <div className="history-tools">
        <strong>{totalCount === undefined ? `${histories.length} 条历史` : `${totalCount} 条历史`}</strong>
        <NativeSearchField
          fieldClassName="search-box"
          value={searchTerm}
          onChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => onSearchTermChange(event.target.value)}
          placeholder="搜索历史"
        />
        <NativeMenu
          className="filter-select"
          value={groupFilter}
          onChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => onGroupFilterChange(event.target.value)}
          title="历史来源"
        >
          <option value="current">当前素材库</option>
          <option value="all">全部来源</option>
          <option value="mixed">混合素材库</option>
          {groups.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => onDateFilterChange(event.target.value)}
          title="按日期筛选"
        />
        <NativeMenu
          className="filter-select"
          value={sortMode}
          onChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (event) => onFavoriteOnlyChange(event.target.checked)}
          />
          <span>收藏</span>
        </label>
        <NativeButton
          className="native-icon-action"
          title="导出当前筛选历史"
          onClick={onExportFiltered}
          disabled={!histories.length}
        >
          <Download size={18} />
        </NativeButton>
        <NativeButton
          className="native-icon-action danger"
          title="清空历史"
          onClick={onClearHistory}
          disabled={!histories.length}
        >
          <Trash2 size={18} />
        </NativeButton>
      </div>
      <div className="history-summary-strip" aria-label="历史摘要">
        <span>当前 {histories.length}</span>
        <span>总计 {totalCount ?? histories.length}</span>
        <span>收藏 {favoriteHistoryIds.size}</span>
        <span>{virtualEnabled ? '虚拟滚动' : '标准列表'}</span>
      </div>
      <div className={virtualEnabled ? 'history-list virtualized' : 'history-list'} ref={historyContainerRef}>
        {virtualBefore ? <div className="list-virtual-spacer" style={{ height: virtualBefore }} /> : null}
        {histories.length ? (
          visibleHistories.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (entry) => {
            const isFavorite = historyFavorite(entry, favoriteHistoryIds)

            return (
              <article
                className={isFavorite ? 'history-row ambient-history-row favorite' : 'history-row ambient-history-row'}
                key={entry.id}
                tabIndex={0}
                onKeyDown={
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (event) => openHistoryFromKeyboard(event, entry)}
              >
                <div className="history-row-main">
                  <div>
                    <strong>{entry.resultName || entry.sourceLabel || entry.groupName || '未知来源'}</strong>
                    <span>
                      {entry.resultSet ? '结果集 · ' : ''}
                      {entry.createdAt} · {entry.countRequested} 条 · {entry.allowRepeat ? '可重复' : '不重复'}
                      {entry.hasMedia ? ' · 图文' : ''} · 预览{' '}
                      {Math.min(entry.resultLength, entry.resultPreview.length)} / {entry.resultLength} 字符
                    </span>
                  </div>
                  <pre>{entry.resultPreview}</pre>
                  <div className="button-row">
                    <NativeButton
                      className={isFavorite ? 'native-icon-action primary' : 'native-icon-action'}
                      title={isFavorite ? '取消收藏' : '收藏历史'}
                      onClick={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => void onToggleFavorite(entry)}
                    >
                      <Pin size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="应用这次历史的生成规则" onClick={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => void onApplyRule(entry)}>
                      <Settings size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="查看完整结果" onClick={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => void onOpenHistory(entry)}>
                      <Maximize2 size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="复制" onClick={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => void onCopyHistory(entry)}>
                      <Copy size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action" title="导出" onClick={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => void onExportHistory(entry)}>
                      <Download size={17} />
                    </NativeButton>
                    <NativeButton className="native-icon-action danger" title="删除" onClick={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
            icon={<Search size={22} />}
            title="没有匹配的历史"
            description={searchTerm || dateFilter || favoriteOnly || groupFilter !== 'current' ? '可以重置筛选条件查看完整历史。' : '生成结果后，这里会保留可复用的历史记录。'}
            action={searchTerm || dateFilter || favoriteOnly || groupFilter !== 'current' ? (
              <NativeButton
                className="native-action-button"
                type="button"
                onClick={
                  /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
    </div>
  )
}
