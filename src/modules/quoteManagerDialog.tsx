import { Check, Download, Pencil, Pin, Plus, Quote, RefreshCw, Save, Shuffle, Trash2, Upload, X } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { DialogPortal, NativeButton, NativeEmptyState, NativeMenu, NativeSearchField, NativeTextArea, NativeTextField } from '../ui/native'
import '../styles/apple-quote-manager-enhancements.css'
import { quoteTags, type QuoteGroup, type QuoteItem, type QuoteSortMode, type QuoteStatusFilter } from './appSupport'

export type QuoteManagerDialogProps = {
  busy: boolean
  editingQuoteId: number | null
  editingQuoteValue: string
  editingQuoteWeight: number
  enabledQuoteCount: number
  filteredQuoteItems: QuoteItem[]
  filteredQuoteTotal: number
  groups: QuoteGroup[]
  newGroupName: string
  quoteInput: string
  quoteInputRef: RefObject<HTMLTextAreaElement | null>
  quoteItemsForGroup: QuoteItem[]
  quoteSearchTerm: string
  quoteSortMode: QuoteSortMode
  quoteStatusFilter: QuoteStatusFilter
  quoteTagFilter: string
  quoteTagOptions: string[]
  quoteWeightSummary: { pinnedCount: number; totalWeight: number }
  renameGroupId: number | null
  renameGroupValue: string
  selectedGroup: QuoteGroup | null
  selectedGroupId: number | null
  onAddQuotes: () => void | Promise<void>
  onCancelEditingQuote: () => void
  onCancelRenameGroup: () => void
  onClose: () => void
  onCreateGroup: () => void | Promise<void>
  onEditingQuoteValueChange: (value: string) => void
  onEditingQuoteWeightChange: (value: number) => void
  onExportGroup: () => void | Promise<void>
  onImportQuotes: () => void | Promise<void>
  onLoadMore: () => void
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
  onUpdateQuote: (quote: QuoteItem, partial: Partial<QuoteItem>) => void | Promise<void>
}

/** Low-frequency manager view; data ownership remains in App so extraction does not duplicate domain state. */
export function QuoteManagerDialog({
  busy,
  editingQuoteId,
  editingQuoteValue,
  editingQuoteWeight,
  enabledQuoteCount,
  filteredQuoteItems,
  filteredQuoteTotal,
  groups,
  newGroupName,
  quoteInput,
  quoteInputRef,
  quoteItemsForGroup,
  quoteSearchTerm,
  quoteSortMode,
  quoteStatusFilter,
  quoteTagFilter,
  quoteTagOptions,
  quoteWeightSummary,
  renameGroupId,
  renameGroupValue,
  selectedGroup,
  selectedGroupId,
  onAddQuotes,
  onCancelEditingQuote,
  onCancelRenameGroup,
  onClose,
  onCreateGroup,
  onEditingQuoteValueChange,
  onEditingQuoteWeightChange,
  onExportGroup,
  onImportQuotes,
  onLoadMore,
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
  const [addOpen, setAddOpen] = useState(() => !quoteItemsForGroup.length)

  return (
    <DialogPortal>
      <section
        className="quote-manager-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="随机语录管理"
        aria-busy={busy}
        data-dialog-busy={busy ? 'true' : undefined}
      >
        <div className="quote-manager">
          <header className="quote-manager-header">
            <div><span className="eyebrow">语录库</span><strong>随机语录管理</strong></div>
            <NativeButton className="native-icon-action" title="关闭" onClick={onClose}><X size={20} /></NativeButton>
          </header>

          <div className="quote-manager-body">
            <aside className="quote-group-panel">
              <div className="group-create">
                <NativeTextField
                  value={newGroupName}
                  onChange={(event) => onNewGroupNameChange(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') void onCreateGroup() }}
                  placeholder="新语录库"
                />
                <NativeButton
                  className="native-icon-action primary"
                  title="新增语录库"
                  onClick={() => void onCreateGroup()}
                  disabled={busy || !newGroupName.trim()}
                >
                  <Plus size={18} />
                </NativeButton>
              </div>

              <div className="quote-group-list">
                {groups.map((group) => (
                  <div
                    className={group.id === selectedGroupId ? 'quote-group-row active' : 'quote-group-row'}
                    key={group.id}
                  >
                    {renameGroupId === group.id ? (
                      <div className="quote-group-main">
                        <NativeTextField
                          value={renameGroupValue}
                          onChange={(event) => onRenameGroupValueChange(event.target.value)}
                          onKeyDown={(event) => { if (event.key === 'Enter') void onRenameGroup() }}
                          autoFocus
                        />
                      </div>
                    ) : (
                      <NativeButton
                        className="quote-group-main"
                        aria-pressed={group.id === selectedGroupId}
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
                            onClick={(event) => { event.stopPropagation(); void onRenameGroup() }}
                          ><Check size={15} /></NativeButton>
                          <NativeButton
                            className="native-icon-action compact"
                            title="取消"
                            onClick={(event) => { event.stopPropagation(); onCancelRenameGroup() }}
                          ><X size={15} /></NativeButton>
                        </>
                      ) : (
                        <>
                          <NativeButton
                            className="native-icon-action compact"
                            title="重命名"
                            onClick={(event) => { event.stopPropagation(); onStartRenameGroup(group) }}
                          ><Pencil size={15} /></NativeButton>
                          <NativeButton
                            className="native-icon-action compact danger"
                            title="删除语录库"
                            onClick={(event) => { event.stopPropagation(); onRequestDeleteGroup(group) }}
                            disabled={busy || groups.length <= 1}
                          ><Trash2 size={15} /></NativeButton>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </aside>

            <section className="quote-editor-panel">
              <div className="quote-editor-head">
                <div><span className="eyebrow">当前语录库</span><strong>{selectedGroup?.name ?? '未选择'}</strong></div>
                <div className="stat-strip">
                  <span>{quoteItemsForGroup.length}{selectedGroup && quoteItemsForGroup.length < selectedGroup.itemCount ? `/${selectedGroup.itemCount}` : ''} 条</span>
                  <span>{enabledQuoteCount} 可用</span>
                  <span>权重 {quoteWeightSummary.totalWeight.toFixed(1)}</span>
                  <span>{quoteWeightSummary.pinnedCount} 置顶</span>
                </div>
              </div>

              <details className="quote-add-disclosure" open={addOpen} onToggle={(event) => setAddOpen(event.currentTarget.open)}>
                <summary><Plus size={17} /><span>添加或导入语录</span><small>支持一行一句的批量输入</small></summary>
                <div className="quote-add-content">
                  <NativeTextArea
                    ref={quoteInputRef}
                    className="quote-input"
                    value={quoteInput}
                    onChange={(event) => onQuoteInputChange(event.target.value)}
                    placeholder="批量输入语录，一行一句"
                    spellCheck={false}
                  />

                  <div className="toolbar split">
                    <span className="helper-text">保存时自动跳过当前语录库内重复内容</span>
                    <div className="button-row">
                      <NativeButton className="native-action-button" onClick={() => void onImportQuotes()} disabled={busy || !selectedGroup}>
                        <Upload size={17} /><span>导入</span>
                      </NativeButton>
                      <NativeButton className="native-action-button" onClick={() => void onExportGroup()} disabled={busy || !quoteItemsForGroup.length}>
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
                <NativeSearchField
                  fieldClassName="search-box"
                  value={quoteSearchTerm}
                  onChange={(event) => onSearchTermChange(event.target.value)}
                  placeholder="搜索语录"
                />
                <NativeMenu
                  className="filter-select"
                  value={quoteStatusFilter}
                  onChange={(event) => onStatusFilterChange(event.target.value as QuoteStatusFilter)}
                  title="语录状态"
                >
                  <option value="all">全部状态</option><option value="enabled">仅启用</option><option value="disabled">仅停用</option><option value="pinned">仅置顶</option>
                </NativeMenu>
                <NativeMenu
                  className="filter-select"
                  value={quoteTagFilter}
                  onChange={(event) => onTagFilterChange(event.target.value)}
                  title="语录标签"
                >
                  <option value="">全部标签</option>
                  {quoteTagOptions.map((tag) => <option value={tag} key={tag}>#{tag}</option>)}
                </NativeMenu>
                <NativeMenu
                  className="filter-select"
                  value={quoteSortMode}
                  onChange={(event) => onSortModeChange(event.target.value as QuoteSortMode)}
                  title="语录排序"
                >
                  <option value="updated_desc">最近更新</option><option value="created_desc">最近添加</option><option value="weight_desc">权重高到低</option><option value="weight_asc">权重低到高</option><option value="pinned_first">固定优先</option>
                </NativeMenu>
                <NativeButton className="native-action-button" onClick={onRefreshQuote} disabled={!enabledQuoteCount}>
                  <Shuffle size={17} /><span>随机</span>
                </NativeButton>
              </div>

              <div className="quote-item-list">
                {filteredQuoteItems.length ? filteredQuoteItems.map((quote) => (
                  <article className={editingQuoteId === quote.id ? 'quote-item-row editing' : 'quote-item-row'} key={quote.id}>
                    <label className="native-switch">
                      <NativeTextField
                        type="checkbox"
                        checked={quote.enabled}
                        onChange={(event) => void onUpdateQuote(quote, { enabled: event.target.checked })}
                        disabled={busy}
                      />
                      <span />
                    </label>

                    <div className="quote-item-content">
                      {editingQuoteId === quote.id ? (
                        <div className="quote-edit-form">
                          <NativeTextArea
                            className="quote-edit-value"
                            value={editingQuoteValue}
                            onChange={(event) => onEditingQuoteValueChange(event.target.value)}
                            onKeyDown={(event) => {
                              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                                event.preventDefault()
                                void onSaveEditingQuote(quote)
                              }
                            }}
                            aria-label="语录内容"
                            rows={1}
                            spellCheck={false}
                            autoFocus
                          />
                          <NativeTextField
                            fieldClassName="quote-edit-weight"
                            leadingIcon={<span>权重</span>}
                            type="number"
                            min={0}
                            step={0.1}
                            value={editingQuoteWeight}
                            onChange={(event) => onEditingQuoteWeightChange(Number(event.target.value))}
                            aria-label="语录权重"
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
                          <NativeButton className={quote.pinned ? 'native-icon-action compact primary' : 'native-icon-action compact'} title={quote.pinned ? '取消置顶' : '置顶标记'} onClick={() => void onUpdateQuote(quote, { pinned: !quote.pinned })} disabled={busy}><Pin size={15} /></NativeButton>
                          <NativeButton className="native-icon-action compact" title="编辑" onClick={() => onStartEditingQuote(quote)} disabled={busy}><Pencil size={15} /></NativeButton>
                          <NativeButton className="native-icon-action compact danger" title="删除" onClick={() => onRequestDeleteQuote(quote)} disabled={busy}><Trash2 size={15} /></NativeButton>
                        </>
                      )}
                    </div>
                  </article>
                )) : (
                  <NativeEmptyState
                    className="native-empty-state"
                    icon={<Quote size={22} />}
                    title="当前没有匹配语录"
                    description={quoteItemsForGroup.length ? '可以重置搜索和筛选条件查看全部语录。' : '可以在上方输入语录内容后保存到当前语录库。'}
                    action={quoteItemsForGroup.length ? (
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
                {filteredQuoteItems.length < filteredQuoteTotal ? (
                  <div className="quote-list-more">
                    <NativeButton className="native-action-button" type="button" onClick={onLoadMore}>
                      <Plus size={16} /><span>继续显示更多</span>
                    </NativeButton>
                    <small>已显示 {filteredQuoteItems.length} / {filteredQuoteTotal}</small>
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        </div>
      </section>
    </DialogPortal>
  )
}
