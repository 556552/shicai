import { Check, Download, Pencil, Pin, Plus, Quote, RefreshCw, Save, Trash2, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import { isBackendAbortError, type BackendRequestOptions } from '../backend'
import { BufferedSearchField, DialogPortal, DraftNumberField, NativeButton, NativeEmptyState, NativeMenu, NativeTextArea, NativeSwitch, NativeTextField, useDismissTransition } from '../ui/native'
import { NativeContextMenu } from '../ui/NativeContextMenu'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import addAsset from '../assets/quotes/add.svg'
import '../styles/apple-quote-manager-enhancements.css'
import {
  errorMessage,
  normalizedWeight,
  quoteTags,
  uniqueTags,
  type QuoteGroup,
  type QuoteExportFormat,
  type QuoteItem,
  type QuotePage,
  type QuotePageQuery,
  type QuoteSortMode,
  type QuoteStatusFilter,
} from './appSupport'
import { IMPORT_REPORT_OVERSCAN, QUOTE_VIRTUAL_ROW_HEIGHT, QUOTE_VIRTUAL_THRESHOLD } from './appRuntimeConstants'
import { VirtualFixedList } from './VirtualFixedList'
import { useMobileTabBarLayout } from './useAppEnvironment'
import {
  applyOfflineQuotePatches,
  compareQuoteItems,
  offlineQuotePatches,
  quotePageProgresses,
  validQuotePage,
} from './quoteManagerPagination'
import type { OfflineEditQueueEntry } from './offlineEditQueue'

const QUOTE_MANAGER_PAGE_SIZE = 120

/** 条数以语录库元数据为准：分页条目可能晚到，不能只用当前页数组判断空库。 */
function quoteLibraryHasItems(group: QuoteGroup | null, items: QuoteItem[]) {
  return Boolean(group?.itemCount || items.length)
}

export type QuoteManagerDialogProps = {
  busy: boolean
  editingQuoteId: number | null
  editingQuoteValue: string
  editingQuoteWeight: number
  groups: QuoteGroup[]
  loadQuotePage: (query: QuotePageQuery, options?: BackendRequestOptions) => Promise<QuotePage>
  newGroupName: string
  offlineQuoteEdits: readonly OfflineEditQueueEntry[]
  quoteInput: string
  quoteInputRef: RefObject<HTMLTextAreaElement | null>
  quoteItemsForGroup: QuoteItem[]
  quoteSearchTerm: string
  quoteSortMode: QuoteSortMode
  quoteStatusFilter: QuoteStatusFilter
  quoteTagFilter: string
  renameGroupId: number | null
  renameGroupValue: string
  selectedGroup: QuoteGroup | null
  selectedGroupId: number | null
  catalogLoading?: boolean
  onAddQuotes: () => void | Promise<void>
  onCancelEditingQuote: () => void
  onCancelRenameGroup: () => void
  onClose: () => void
  onCreateGroup: () => void | Promise<void>
  onEditingQuoteValueChange: (value: string) => void
  onEditingQuoteWeightChange: (value: number) => void
  onExportGroup: (format?: QuoteExportFormat) => void | Promise<void>
  onImportQuotes: () => void | Promise<void>
  onNewGroupNameChange: (value: string) => void
  onQuoteInputChange: (value: string) => void
  onRefreshQuote: () => void
  onRenameGroup: () => void | Promise<void>
  onRenameGroupValueChange: (value: string) => void
  onRequestDeleteGroup: (group: QuoteGroup) => void
  onRequestDeleteQuote: (quote: QuoteItem) => void
  onResetFilters: () => void
  onSaveEditingQuote: (quote: QuoteItem) => void | Promise<void>
  onSearchTermChange: (value: string) => void
  onSelectGroup: (groupId: number) => void
  onSortModeChange: (value: QuoteSortMode) => void
  onStartEditingQuote: (quote: QuoteItem) => void
  onStartRenameGroup: (group: QuoteGroup) => void
  onStatusFilterChange: (value: QuoteStatusFilter) => void
  onTagFilterChange: (value: string) => void
  onUpdateQuote: (quote: QuoteItem, partial: Partial<QuoteItem>) => void | Promise<unknown>
}

type QuoteManagerPageOptions = Pick<QuoteManagerDialogProps,
  'loadQuotePage' | 'offlineQuoteEdits' | 'quoteItemsForGroup' | 'quoteSearchTerm' | 'quoteSortMode' | 'quoteStatusFilter' | 'quoteTagFilter' | 'selectedGroupId'
>

/** 管理器打开后才读取、筛选和汇总大库，避免增加首屏计算与传输。 */
function useQuoteManagerPage(options: QuoteManagerPageOptions) {
  const {
    loadQuotePage,
    offlineQuoteEdits,
    quoteItemsForGroup,
    quoteSearchTerm,
    quoteSortMode,
    quoteStatusFilter,
    quoteTagFilter,
    selectedGroupId,
  } = options
  const [pageState, setPageState] = useState<{
    key: string
    page: QuotePage
    seenCursors: Set<string>
    lastOffset: number
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [pageErrorState, setPageErrorState] = useState<{ key: string; message: string } | null>(null)
  const [retryVersion, setRetryVersion] = useState(0)
  const [fallbackPage, setFallbackPage] = useState({ key: '', limit: QUOTE_MANAGER_PAGE_SIZE })
  const requestVersionRef = useRef(0)
  const requestControllerRef = useRef<AbortController | null>(null)
  const query = useMemo<QuotePageQuery | null>(() => selectedGroupId ? {
    groupId: selectedGroupId,
    searchTerm: quoteSearchTerm,
    statusFilter: quoteStatusFilter,
    tagFilter: quoteTagFilter,
    sortMode: quoteSortMode,
  } : null, [quoteSearchTerm, quoteSortMode, quoteStatusFilter, quoteTagFilter, selectedGroupId])
  const queryKey = query ? JSON.stringify(query) : ''
  const pendingQuotePatches = useMemo(() => offlineQuotePatches(offlineQuoteEdits), [offlineQuoteEdits])
  const localItems = useMemo(() => {
    const keyword = quoteSearchTerm.trim().toLowerCase()
    // 本地回退先覆盖待同步编辑，再筛选和分页，保证离线置顶立即生效。
    return applyOfflineQuotePatches(quoteItemsForGroup, pendingQuotePatches, quoteSortMode)
      .filter((item) => {
        if (quoteStatusFilter === 'enabled' && !item.enabled) return false
        if (quoteStatusFilter === 'disabled' && item.enabled) return false
        if (quoteStatusFilter === 'pinned' && !item.pinned) return false
        const tags = quoteTags(item)
        if (quoteTagFilter && !tags.includes(quoteTagFilter)) return false
        return !keyword || item.value.toLowerCase().includes(keyword) || tags.some((tag) => tag.includes(keyword.replace(/^#/, '')))
      })
      .sort((left, right) => compareQuoteItems(left, right, quoteSortMode))
  }, [pendingQuotePatches, quoteItemsForGroup, quoteSearchTerm, quoteSortMode, quoteStatusFilter, quoteTagFilter])
  const localSummary = useMemo(() => {
    // 一次遍历汇总离线数据，避免为启用、置顶和标签分别创建中间数组。
    let enabledCount = 0, pinnedCount = 0, totalWeight = 0
    const tags: string[] = []
    for (const item of quoteItemsForGroup) {
      if (item.enabled) {
        enabledCount += 1
        totalWeight += normalizedWeight(item.weight)
      }
      if (item.pinned) pinnedCount += 1
      tags.push(...quoteTags(item))
    }
    return { enabledCount, pinnedCount, tags: uniqueTags(tags), totalWeight }
  }, [quoteItemsForGroup])

  useEffect(() => {
    if (!query) return
    const version = ++requestVersionRef.current
    requestControllerRef.current?.abort()
    const controller = new AbortController()
    requestControllerRef.current = controller
    // BufferedSearchField 已做 180ms 输入防抖，此处直接发起请求即可，避免叠加二次延迟。
    const timer = window.setTimeout(() => {
      setLoading(true)
      setPageErrorState((current) => current?.key === queryKey ? null : current)
      void loadQuotePage({ ...query, limit: QUOTE_MANAGER_PAGE_SIZE, offset: 0 }, { signal: controller.signal })
        .then((page) => {
          if (!validQuotePage(page, query.groupId)) throw new Error('语录分页响应无效')
          if (requestVersionRef.current === version) {
            setPageState({
              key: queryKey,
              page,
              seenCursors: new Set(page.nextCursor ? [page.nextCursor] : []),
              lastOffset: page.offset,
            })
          }
        })
        .catch((error) => {
          if (!isBackendAbortError(error) && requestVersionRef.current === version) {
            setPageErrorState({ key: queryKey, message: errorMessage(error) })
          }
        })
        .finally(() => {
          if (requestVersionRef.current === version) setLoading(false)
        })
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [loadQuotePage, query, queryKey, quoteItemsForGroup, quoteSearchTerm, retryVersion])

  const page = pageState?.key === queryKey ? pageState.page : null
  const lastOffset = pageState?.key === queryKey ? pageState.lastOffset : 0
  const seenCursors = useMemo(
    () => pageState?.key === queryKey ? pageState.seenCursors : new Set<string>(),
    [pageState, queryKey],
  )
  const loadMore = useCallback(() => {
    if (!page?.hasMore || !query) {
      setFallbackPage((current) => ({
        key: queryKey,
        limit: (current.key === queryKey ? current.limit : QUOTE_MANAGER_PAGE_SIZE) + QUOTE_MANAGER_PAGE_SIZE,
      }))
      return
    }
    const version = ++requestVersionRef.current
    requestControllerRef.current?.abort()
    const controller = new AbortController()
    requestControllerRef.current = controller
    setLoading(true)
    setPageErrorState((current) => current?.key === queryKey ? null : current)
    void loadQuotePage({
      ...query,
      limit: QUOTE_MANAGER_PAGE_SIZE,
      offset: page.items.length,
      ...(page.nextCursor ? { cursor: page.nextCursor } : {}),
    }, { signal: controller.signal })
      .then((nextPage) => {
        if (!validQuotePage(nextPage, query.groupId)) throw new Error('语录分页响应无效')
        if (!quotePageProgresses({ ...page, offset: lastOffset }, nextPage, seenCursors)) {
          throw new Error('语录分页没有继续前进')
        }
        if (requestVersionRef.current !== version) return
        const items = [...page.items, ...nextPage.items]
        setPageState({
          key: queryKey,
          seenCursors: new Set([...seenCursors, ...(nextPage.nextCursor ? [nextPage.nextCursor] : [])]),
          lastOffset: nextPage.offset,
          page: {
            ...page,
            items,
            limit: items.length,
            total: nextPage.total,
            hasMore: nextPage.hasMore,
            nextCursor: nextPage.nextCursor,
          },
        })
      })
      .catch((error) => {
        if (!isBackendAbortError(error) && requestVersionRef.current === version) {
          setPageErrorState({ key: queryKey, message: errorMessage(error) })
        }
      })
      .finally(() => {
        if (requestVersionRef.current === version) setLoading(false)
      })
  }, [lastOffset, loadQuotePage, page, query, queryKey, seenCursors])

  useEffect(() => () => requestControllerRef.current?.abort(), [])

  const fallbackLimit = fallbackPage.key === queryKey ? fallbackPage.limit : QUOTE_MANAGER_PAGE_SIZE
  const pageError = pageErrorState?.key === queryKey ? pageErrorState.message : ''
  const filteredItems = useMemo(() => page
    ? applyOfflineQuotePatches(page.items, pendingQuotePatches, quoteSortMode)
    : localItems.slice(0, fallbackLimit), [fallbackLimit, localItems, page, pendingQuotePatches, quoteSortMode])
  return {
    enabledCount: page?.enabledCount ?? localSummary.enabledCount,
    filteredItems,
    filteredTotal: page?.total ?? localItems.length,
    loadMore,
    loading,
    pageError,
    pageReady: Boolean(page),
    retry: () => setRetryVersion((current) => current + 1),
    tags: page?.tags ?? localSummary.tags,
    weightSummary: page ? { pinnedCount: page.pinnedCount, totalWeight: page.totalWeight } : localSummary,
  }
}

/** Low-frequency manager view; data ownership remains in App so extraction does not duplicate domain state. */
export function QuoteManagerDialog({
  busy,
  editingQuoteId,
  editingQuoteValue,
  editingQuoteWeight,
  groups,
  loadQuotePage,
  newGroupName,
  offlineQuoteEdits,
  quoteInput,
  quoteInputRef,
  quoteItemsForGroup,
  quoteSearchTerm,
  quoteSortMode,
  quoteStatusFilter,
  quoteTagFilter,
  renameGroupId,
  renameGroupValue,
  selectedGroup,
  selectedGroupId,
  catalogLoading = false,
  onAddQuotes,
  onCancelEditingQuote,
  onCancelRenameGroup,
  onClose,
  onCreateGroup,
  onEditingQuoteValueChange,
  onEditingQuoteWeightChange,
  onExportGroup,
  onImportQuotes,
  onNewGroupNameChange,
  onQuoteInputChange,
  onRefreshQuote,
  onRenameGroup,
  onRenameGroupValueChange,
  onRequestDeleteGroup,
  onRequestDeleteQuote,
  onResetFilters,
  onSaveEditingQuote,
  onSearchTermChange,
  onSelectGroup,
  onSortModeChange,
  onStartEditingQuote,
  onStartRenameGroup,
  onStatusFilterChange,
  onTagFilterChange,
  onUpdateQuote,
}: QuoteManagerDialogProps) {
  const [addOpen, setAddOpen] = useState(() => !quoteLibraryHasItems(selectedGroup, quoteItemsForGroup))
  const [addOpenGroupId, setAddOpenGroupId] = useState(selectedGroupId)
  const [contextMenu, setContextMenu] = useState<{ quote: QuoteItem; x: number; y: number } | null>(null)
  const [exportFormat, setExportFormat] = useState<QuoteExportFormat>('text')
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  const [virtualHeights, setVirtualHeights] = useState({ normal: QUOTE_VIRTUAL_ROW_HEIGHT, editing: QUOTE_VIRTUAL_ROW_HEIGHT })
  // 只测量已挂载行；编辑行通过既有 expandedRow 增高，不改变前序行的滚动锚点。
  const measureQuoteRow = useCallback((row: HTMLElement | null) => {
    if (!row) return
    const measure = () => {
      const list = row.parentElement
      if (!list?.classList.contains('virtualized')) return
      const style = getComputedStyle(row)
      // CSS 高度不受弹窗开场 transform 影响，仍保留布局使用的小数精度。
      const height = Number.parseFloat(style.height) + Number.parseFloat(style.marginTop) + Number.parseFloat(style.marginBottom) + (Number.parseFloat(getComputedStyle(list).rowGap) || 0)
      const kind = row.classList.contains('editing') ? 'editing' : 'normal'
      setVirtualHeights((current) => current[kind] === height ? current : { ...current, [kind]: height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  }, [])
  // 只在切换语录库时重判默认展开；条目分页返回后不要把用户已展开/收起的录入区弹回去。
  if (addOpenGroupId !== selectedGroupId) {
    setAddOpenGroupId(selectedGroupId)
    setAddOpen(!quoteLibraryHasItems(selectedGroup, quoteItemsForGroup))
  }
  const managerPage = useQuoteManagerPage({
    loadQuotePage,
    offlineQuoteEdits,
    quoteItemsForGroup,
    quoteSearchTerm,
    quoteSortMode,
    quoteStatusFilter,
    quoteTagFilter,
    selectedGroupId,
  })
  const {
    enabledCount: enabledQuoteCount,
    filteredItems: filteredQuoteItems,
    filteredTotal: filteredQuoteTotal,
    loadMore: onLoadMore,
    loading,
    pageError,
    pageReady,
    retry: retryPage,
    tags: quoteTagOptions,
    weightSummary: quoteWeightSummary,
  } = managerPage
  // 中文注释：目录条数先到、分页还没回来时不能画成空库；loading 要等 timeout 才翻开，首帧也要挡住。
  const awaitingQuoteItems = !pageError && (
    catalogLoading || loading || Boolean(selectedGroup?.itemCount && !pageReady && !filteredQuoteItems.length)
  )

  const hasQuoteFilters = Boolean(quoteSearchTerm.trim() || quoteStatusFilter !== 'all' || quoteTagFilter)
  const canResetQuoteFilters = hasQuoteFilters || quoteLibraryHasItems(selectedGroup, quoteItemsForGroup)

  const openContextMenu = (quote: QuoteItem, x: number, y: number, trigger: HTMLElement) => {
    trigger.focus({ preventScroll: true })
    setContextMenu({ quote, x, y })
  }

  const openContextMenuFromPointer = (event: ReactMouseEvent<HTMLElement>, quote: QuoteItem) => {
    event.preventDefault()
    openContextMenu(quote, event.clientX, event.clientY, event.currentTarget)
  }

  const runContextAction = (action: (quote: QuoteItem) => void | Promise<unknown>) => {
    if (!contextMenu) return
    const quote = contextMenu.quote
    setContextMenu(null)
    void action(quote)
  }

  const { closing, requestClose } = useDismissTransition(onClose)

  return (
    <DialogPortal>
      <section
        className={`quote-manager-overlay${closing ? ' closing' : ''}`}
        role="dialog"
        aria-modal={!leaveWorkspaceChrome}
        {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
        aria-label="随机语录管理"
        aria-busy={busy || loading}
        data-dialog-busy={busy ? 'true' : undefined}
      >
        <div className={`quote-manager${closing ? ' closing' : ''}`}>
          <header className="quote-manager-header">
            <strong>语录管理</strong>
            <NativeButton className="native-icon-action" title="关闭" aria-label="关闭语录管理" onClick={requestClose}><NativeCloseIcon /></NativeButton>
          </header>

          <div className="quote-manager-body">
            <aside className="quote-group-panel">
              <div className="group-create">
                <NativeTextField
                  value={newGroupName}
                  onChange={(event) => onNewGroupNameChange(event.target.value)}
                  onKeyDown={(event) => {
                    // 中文输入法确认候选也会发送 Enter，提交必须等待组合输入结束。
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !busy && newGroupName.trim()) void onCreateGroup()
                  }}
                  aria-label="新语录库"
                  disabled={busy}
                  placeholder="新语录库"
                />
                <NativeButton
                  className="native-icon-action primary"
                  title="新增语录库"
                  aria-label="新增语录库"
                  onClick={() => void onCreateGroup()}
                  disabled={busy || !newGroupName.trim()}
                >
                  <span aria-hidden="true">+</span>
                </NativeButton>
              </div>

              <div className="quote-group-list">
                {catalogLoading && !groups.length ? (
                  <p className="helper-text">正在载入语录库</p>
                ) : groups.map((group) => (
                  <div
                    className={group.id === selectedGroupId ? 'quote-group-row active' : 'quote-group-row'}
                    key={group.id}
                  >
                    {renameGroupId === group.id ? (
                      <div className="quote-group-main">
                        <NativeTextField
                          value={renameGroupValue}
                          onChange={(event) => onRenameGroupValueChange(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                            if (event.key === 'Enter' && !busy && renameGroupValue.trim()) void onRenameGroup()
                            if (event.key === 'Escape') {
                              event.preventDefault()
                              event.stopPropagation()
                              onCancelRenameGroup()
                            }
                          }}
                          aria-label="语录库名称"
                          disabled={busy}
                          autoFocus
                        />
                      </div>
                    ) : (
                      <NativeButton
                        className="quote-group-main"
                        aria-pressed={group.id === selectedGroupId}
                        disabled={busy}
                        onClick={() => onSelectGroup(group.id)}
                      >
                        <strong>{group.name}</strong><span>{group.itemCount} 条</span>
                      </NativeButton>
                    )}
                    <div className="row-actions">
                      {renameGroupId === group.id ? (
                        <>
                          <NativeButton
                            className="native-icon-action compact primary"
                            title="保存"
                            disabled={busy || !renameGroupValue.trim()}
                            onClick={(event) => { event.stopPropagation(); void onRenameGroup() }}
                          ><Check size={15} /></NativeButton>
                          <NativeButton
                            className="native-icon-action compact"
                            title="取消"
                            disabled={busy}
                            onClick={(event) => { event.stopPropagation(); onCancelRenameGroup() }}
                          ><X size={15} /></NativeButton>
                        </>
                      ) : (
                        <>
                          <NativeButton
                            className="native-icon-action compact"
                            title="重命名"
                            disabled={busy}
                            onClick={(event) => { event.stopPropagation(); onStartRenameGroup(group) }}
                          ><span>编辑</span></NativeButton>
                          <NativeButton
                            className="native-icon-action compact"
                            title="删除语录库"
                            onClick={(event) => { event.stopPropagation(); onRequestDeleteGroup(group) }}
                            disabled={busy || groups.length <= 1}
                          ><span>删除</span></NativeButton>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </aside>

            <section className="quote-editor-panel">
              <div className="quote-editor-head">
                <div><span className="eyebrow">当前语录库</span><strong>{
                  selectedGroup?.name
                    ?? (catalogLoading ? '正在载入' : '未选择')
                }</strong></div>
                <div className="stat-strip">
                  <span>{selectedGroup?.itemCount ?? quoteItemsForGroup.length} 条</span>
                  <span>{enabledQuoteCount} 可用</span>
                  <span>权重 {quoteWeightSummary.totalWeight.toFixed(1)}</span>
                  <span>{quoteWeightSummary.pinnedCount} 置顶</span>
                </div>
              </div>

              <details className="quote-add-disclosure" open={addOpen} onToggle={(event) => setAddOpen(event.currentTarget.open)}>
                <summary><NativeAssetIcon asset={addAsset} size={16} /><span>添加或导入语录</span><small>支持一行一句的批量输入</small></summary>
                <div className="quote-add-content">
                  <NativeTextArea
                    ref={quoteInputRef}
                    className="quote-input"
                    value={quoteInput}
                    onChange={(event) => onQuoteInputChange(event.target.value)}
                    aria-label="批量输入语录"
                    placeholder="批量输入语录，一行一句"
                    spellCheck={false}
                  />

                  <div className="toolbar split">
                    <span className="helper-text">保存时自动跳过当前语录库内重复内容</span>
                    <div className="button-row">
                      <NativeButton className="native-action-button" onClick={() => void onImportQuotes()} disabled={busy || !selectedGroup}>
                        <Upload size={17} /><span>导入</span>
                      </NativeButton>
                      <NativeMenu
                        className="filter-select quote-export-format"
                        value={exportFormat}
                        onChange={(event) => setExportFormat(event.target.value as QuoteExportFormat)}
                        title="导出格式"
                        aria-label="导出格式"
                        disabled={busy || !selectedGroup?.itemCount}
                      >
                        <option value="text">TXT 仅内容</option>
                        <option value="json">JSON 内容与设置</option>
                      </NativeMenu>
                      <NativeButton className="native-action-button" onClick={() => void onExportGroup(exportFormat)} disabled={busy || !selectedGroup?.itemCount}>
                        <Download size={17} /><span>导出</span>
                      </NativeButton>
                      <NativeButton className="native-action-button primary" onClick={() => void onAddQuotes()} disabled={busy || !selectedGroup || !quoteInput.trim()}>
                        <Save size={17} /><span>保存语录</span>
                      </NativeButton>
                    </div>
                  </div>
                </div>
              </details>

              <div className="list-tools quote-list-tools">
                <BufferedSearchField
                  fieldClassName="search-box"
                  value={quoteSearchTerm}
                  onValueChange={onSearchTermChange}
                  placeholder="搜索语录"
                />
                <NativeMenu
                  className="filter-select"
                  value={quoteStatusFilter}
                  onChange={(event) => onStatusFilterChange(event.target.value as QuoteStatusFilter)}
                  title="语录状态"
                  aria-label="语录状态"
                >
                  <option value="all">全部状态</option><option value="enabled">仅启用</option><option value="disabled">仅停用</option><option value="pinned">仅置顶</option>
                </NativeMenu>
                <NativeMenu
                  className="filter-select"
                  value={quoteTagFilter}
                  onChange={(event) => onTagFilterChange(event.target.value)}
                  title="语录标签"
                  aria-label="语录标签"
                >
                  <option value="">全部标签</option>
                  {quoteTagOptions.map((tag) => <option value={tag} key={tag}>#{tag}</option>)}
                </NativeMenu>
                <NativeMenu
                  className="filter-select quote-sort-select"
                  value={quoteSortMode}
                  onChange={(event) => onSortModeChange(event.target.value as QuoteSortMode)}
                  title="语录排序"
                  aria-label="语录排序"
                >
                  <option value="created_desc">最近添加</option><option value="updated_desc">最近更新</option><option value="weight_desc">权重高到低</option><option value="weight_asc">权重低到高</option><option value="pinned_first">固定优先</option>
                </NativeMenu>
                <NativeButton className="native-action-button" onClick={onRefreshQuote} disabled={!enabledQuoteCount}>
                  <span>随机</span>
                </NativeButton>
              </div>

              {pageError && filteredQuoteItems.length ? (
                <div className="notice compact quote-page-error" role="alert">
                  <span>语录分页载入失败：{pageError}</span>
                  <NativeButton className="native-action-button" type="button" onClick={retryPage} disabled={loading}>
                    <RefreshCw size={16} /><span>重试</span>
                  </NativeButton>
                </div>
              ) : null}

              <VirtualFixedList
                items={filteredQuoteItems}
                threshold={QUOTE_VIRTUAL_THRESHOLD}
                rowHeight={virtualHeights.normal}
                expandedRow={editingQuoteId === null ? undefined : { index: filteredQuoteItems.findIndex((quote) => quote.id === editingQuoteId), extraHeight: Math.max(0, virtualHeights.editing - virtualHeights.normal) }}
                overscan={IMPORT_REPORT_OVERSCAN}
                className="quote-item-list"
                renderRow={(quote) => (
                  <article
                    className={editingQuoteId === quote.id ? 'quote-item-row editing' : 'quote-item-row'}
                    key={quote.id}
                    data-quote-id={quote.id}
                    ref={measureQuoteRow}
                    tabIndex={0}
                    onContextMenu={(event) => openContextMenuFromPointer(event, quote)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return
                      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                      event.preventDefault()
                      const bounds = event.currentTarget.getBoundingClientRect()
                      openContextMenu(quote, bounds.left + Math.min(bounds.width, 240), bounds.top + 40, event.currentTarget)
                    }}
                  >
                    <NativeSwitch
                      aria-label="启用语录"
                      checked={quote.enabled}
                      onChange={(event) => void onUpdateQuote(quote, { enabled: event.target.checked })}
                      disabled={busy}
                    />

                    <div className="quote-item-content">
                      {editingQuoteId === quote.id ? (
                        <div
                          className="quote-edit-form"
                          data-dialog-escape="local"
                          onKeyDown={(event) => {
                            if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                              event.preventDefault()
                              event.stopPropagation()
                              onCancelEditingQuote()
                            }
                          }}
                        >
                          <NativeTextArea
                            className="quote-edit-value"
                            value={editingQuoteValue}
                            onChange={(event) => onEditingQuoteValueChange(event.target.value)}
                            onKeyDown={(event) => {
                              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !busy) {
                                event.preventDefault()
                                void onSaveEditingQuote(quote)
                              }
                            }}
                            aria-label="语录内容"
                            disabled={busy}
                            rows={1}
                            spellCheck={false}
                            autoFocus
                          />
                          <DraftNumberField
                            fieldClassName="quote-edit-weight"
                            leadingIcon={<span>权重</span>}
                            min={0}
                            step={0.1}
                            fallbackValue={0}
                            value={editingQuoteWeight}
                            onValueChange={onEditingQuoteWeightChange}
                            aria-label="语录权重"
                            disabled={busy}
                          />
                        </div>
                      ) : (
                        <>
                          <strong>{quote.value}</strong>
                          <span>权重 {quote.weight}{' · '}点击 {quote.clickCount ?? 0}{quote.pinned ? ' · 已置顶' : ''}{quoteTags(quote).length ? ` · ${quoteTags(quote).map((tag) => `#${tag}`).join(' ')}` : ''}</span>
                        </>
                      )}
                    </div>

                    <div className="row-actions">
                      {editingQuoteId === quote.id ? (
                        <>
                          <NativeButton className="native-icon-action compact primary" title="保存" onClick={() => void onSaveEditingQuote(quote)} disabled={busy || !editingQuoteValue.trim()}><Check size={15} /></NativeButton>
                          <NativeButton className="native-icon-action compact" title="取消" onClick={onCancelEditingQuote} disabled={busy}><X size={15} /></NativeButton>
                        </>
                      ) : (
                        <>
                          <NativeButton className={`native-action-button compact${quote.pinned ? ' primary' : ''}`} title={quote.pinned ? '取消置顶' : '置顶标记'} onClick={() => void onUpdateQuote(quote, { pinned: !quote.pinned })} disabled={busy}><span>{quote.pinned ? '已置顶' : '置顶'}</span></NativeButton>
                          <NativeButton className="native-icon-action compact" title="更多语录操作" onClick={(event) => {
                            const bounds = event.currentTarget.getBoundingClientRect()
                            openContextMenu(quote, bounds.right - 8, bounds.bottom + 4, event.currentTarget)
                          }} disabled={busy}><span aria-hidden="true">···</span></NativeButton>
                        </>
                      )}
                    </div>
                  </article>
                )}
                emptyState={pageError ? (
                  <NativeEmptyState
                    className="native-empty-state"
                    icon={<RefreshCw size={22} />}
                    title="语录载入失败"
                    description={pageError}
                    action={<NativeButton className="native-action-button" type="button" onClick={retryPage} disabled={loading}><RefreshCw size={16} /><span>重试</span></NativeButton>}
                  />
                ) : awaitingQuoteItems ? (
                  <NativeEmptyState
                    className="native-empty-state"
                    icon={<RefreshCw size={22} />}
                    title={catalogLoading ? '正在载入语录库' : '正在载入语录'}
                    description={catalogLoading ? '语录库目录稍后到达，条目会按当前库分页读取。' : '大型语录库会按需读取，首屏保持轻量。'}
                  />
                ) : (
                  <NativeEmptyState
                    className="native-empty-state"
                    icon={<Quote size={22} />}
                    title="当前没有匹配语录"
                    description={canResetQuoteFilters ? '可以重置搜索和筛选条件查看全部语录。' : '可以在上方输入语录内容后保存到当前语录库。'}
                    action={canResetQuoteFilters ? (
                      <NativeButton className="native-action-button" type="button" onClick={onResetFilters}><RefreshCw size={16} /><span>重置筛选</span></NativeButton>
                    ) : (
                      <NativeButton
                        className="native-action-button primary"
                        type="button"
                        onClick={() => {
                          setAddOpen(true)
                          window.setTimeout(() => quoteInputRef.current?.focus(), 0)
                        }}
                      ><Plus size={16} /><span>添加语录</span></NativeButton>
                    )}
                  />
                )}
                footer={filteredQuoteItems.length < filteredQuoteTotal ? (
                  <div className="quote-list-more">
                    <NativeButton className="native-action-button" type="button" onClick={onLoadMore} disabled={loading}>
                      {loading ? <RefreshCw size={16} /> : <Plus size={16} />}<span>{loading ? '正在载入' : '继续显示更多'}</span>
                    </NativeButton>
                    <small>已显示 {filteredQuoteItems.length} / {filteredQuoteTotal}</small>
                  </div>
                ) : null}
              />
            </section>
          </div>
        </div>
        <NativeContextMenu
          label={`${contextMenu?.quote.value.slice(0, 24) || '语录'} 操作`}
          open={Boolean(contextMenu)}
          x={contextMenu?.x ?? 0}
          y={contextMenu?.y ?? 0}
          onClose={() => setContextMenu(null)}
        >
          <NativeButton role="menuitem" onClick={() => runContextAction(onStartEditingQuote)}><Pencil size={16} /><span>编辑语录</span></NativeButton>
          <NativeButton role="menuitem" onClick={() => runContextAction((quote) => onUpdateQuote(quote, { pinned: !quote.pinned }))}><Pin size={16} /><span>{contextMenu?.quote.pinned ? '取消置顶' : '置顶'}</span></NativeButton>
          <NativeButton role="menuitem" onClick={() => runContextAction((quote) => onUpdateQuote(quote, { enabled: !quote.enabled }))}><RefreshCw size={16} /><span>{contextMenu?.quote.enabled ? '停用语录' : '启用语录'}</span></NativeButton>
          <NativeButton className="danger" role="menuitem" onClick={() => runContextAction(onRequestDeleteQuote)}><Trash2 size={16} /><span>删除语录</span></NativeButton>
        </NativeContextMenu>
      </section>
    </DialogPortal>
  )
}
