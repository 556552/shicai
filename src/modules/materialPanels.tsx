import { Archive, Braces, Check, Copy, Download, GitMerge, Pencil, Pin, SlidersHorizontal, Star, Trash2 } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import materialNote from '../assets/dialogs/connection-note.svg'
import { NativeAssetIcon, NativeCloseIcon } from '../ui/NativeAssetIcon'
import type {
  MaterialGroup,
  MaterialItem,
  MaterialSortMode,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialWeightFilter,
} from './appSupport'
import { DEFAULT_MATERIAL_SORT_MODE } from './materialSequence'
import {
  DialogPortal,
  BufferedSearchField,
  LibrarySidebar,
  NativeButton,
  NativeMenu,
  NativeDialog,
  NativePopover,
  NativeSelectField,
  NativeSheet,
  NativeTextField,
  type NativeSelectOption
} from '../ui/native'
import type { MaterialFieldSchema } from '../customFields'
import { MOBILE_CHROME_QUERY, useMobileTabBarLayout, useStableEvent } from './useAppEnvironment'
import { useDialogA11y } from './dialogA11y'
import { useDismissTransition } from '../ui/useDismissTransition'
import { MaterialLibraryCreateDialog } from './MaterialLibraryCreateDialog'
import type { MaterialMoveReceipt } from './useMaterialItemActions'

// 与顶栏「更多」同一档：<1024 时 html/body overflow:hidden，absolute Popover 会被裁出屏外。
function useMobileMaterialToolsLayout() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_CHROME_QUERY).matches)
  useEffect(() => {
    const query = window.matchMedia(MOBILE_CHROME_QUERY)
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return mobile
}

const materialStatusOptions: NativeSelectOption<MaterialStatusFilter>[] = [
  { value: 'all', label: '全部状态' },
  { value: 'enabled', label: '仅启用' },
  { value: 'disabled', label: '仅停用' },
  { value: 'favorite', label: '仅收藏' },
  { value: 'pinned', label: '仅置顶' },
]

const materialTypeOptions: NativeSelectOption<MaterialTypeFilter>[] = [
  { value: 'all', label: '全部类型' },
  { value: 'text', label: '文本' },
  { value: 'multiline', label: '多行文本' },
  { value: 'image', label: '单图' },
  { value: 'gallery', label: '多图' },
  { value: 'mixed', label: '图文' },
]

const materialWeightOptions: NativeSelectOption<MaterialWeightFilter>[] = [
  { value: 'all', label: '全部权重' },
  { value: 'zero', label: '权重 0' },
  { value: 'positive', label: '权重大于 0' },
  { value: 'heavy', label: '权重 ≥ 2' },
]

const materialSortOptions: NativeSelectOption<MaterialSortMode>[] = [
  { value: 'created_desc', label: '最近添加' },
  { value: 'updated_desc', label: '最近更新' },
  { value: 'weight_desc', label: '权重高到低' },
  { value: 'weight_asc', label: '权重低到高' },
  { value: 'type_asc', label: '按类型' },
]

export type MaterialGroupPanelProps = {
  navigation?: ReactNode
  footer?: ReactNode
}

export function MaterialGroupPanel({
  navigation,
  footer,
}: MaterialGroupPanelProps) {
  return (
    <LibrarySidebar className="native-panel group-panel" aria-label="素材库">
      {navigation}
      {footer}
    </LibrarySidebar>
  )
}

export type MaterialLibraryDialogProps = {
  busy: boolean
  children: ReactNode
  /** 文件视图沿用同一弹层，按需替换标题栏与无障碍名称。 */
  className?: string
  description: ReactNode
  header?: ReactNode
  headerActions?: ReactNode
  label?: string
  manageFocus?: boolean
  closeBehavior?: 'dismiss' | 'navigate'
  contentKey?: number | string
  onClose: () => void
  title: ReactNode
}

export function MaterialLibraryDialog({
  busy,
  children,
  className,
  description,
  header,
  headerActions,
  label = '素材库内容',
  manageFocus = false,
  closeBehavior = 'dismiss',
  contentKey,
  onClose,
  title,
}: MaterialLibraryDialogProps) {
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  const overlayRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const dialogId = useId()
  useLayoutEffect(() => {
    // 新库从正文顶部开始；同库刷新与文件视图切换继续保留当前阅读位置。
    bodyRef.current?.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [contentKey])
  const { closing, requestClose: dismiss } = useDismissTransition(!busy && closeBehavior === 'dismiss' ? onClose : undefined)
  const requestClose = useStableEvent(() => {
    if (busy || closing) return
    if (closeBehavior === 'navigate') onClose()
    else {
      // 关闭按钮、遮罩和 Escape 共用退场；同层文件返回只换内容，不卸载或重新入场。
      if (overlayRef.current) overlayRef.current.inert = true
      dismiss()
    }
  })
  useDialogA11y({ active: manageFocus, activeKey: `${dialogId}:${contentKey ?? ''}:${leaveWorkspaceChrome}`, constrainToRef: overlayRef, onEscape: requestClose })
  return (
    <DialogPortal>
      <section
        className={`material-library-dialog-overlay${closing ? ' closing' : ''}`}
        inert={closing || undefined}
        ref={overlayRef}
        data-managed-native={manageFocus ? 'true' : undefined}
        role="dialog"
        aria-modal={!leaveWorkspaceChrome}
        {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
        aria-label={label}
        aria-busy={busy}
        data-dialog-busy={busy ? 'true' : undefined}
        onMouseDown={
          (event) => {
          if (event.target === event.currentTarget) requestClose()
        }}
      >
        <div className={`material-library-dialog${className ? ` ${className}` : ''}${closing ? ' closing' : ''}`}>
          <header className="material-library-dialog-header" style={headerActions ? { gridTemplateColumns: 'minmax(0, 1fr) auto auto' } : undefined}>
            {header ?? <>
            <div>
              <span className="eyebrow">素材库内容</span>
              <strong>{title}</strong>
              <small>{description}</small>
            </div>
            {headerActions}
            <NativeButton
              className="native-icon-action"
              type="button"
              title="关闭"
              aria-label="关闭素材库内容"
              onClick={requestClose}
              disabled={busy || closing}
            >
              <NativeCloseIcon />
            </NativeButton>
            </>}
          </header>
          <div className="material-library-dialog-body" ref={bodyRef}>{children}</div>
        </div>
      </section>
    </DialogPortal>
  )
}

export function MaterialRowActions({
  item,
  pending = false,
  onDelete,
  onEdit,
  onFavorite,
  onPin,
}: {
  item: MaterialItem
  pending?: boolean
  onDelete: () => void
  onEdit: () => void
  onFavorite: () => void
  onPin: () => void
}) {
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); anchorRef.current?.focus({ preventScroll: true }) }
  const run = (action: () => void) => { setOpen(false); action() }

  return (
    <span className="material-row-menu-anchor" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }} onKeyDownCapture={(event) => {
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close() }
    }}>
      <NativePopover
        open={open}
        placement="bottom-end"
        aria-label="素材操作"
        data-dialog-escape="local"
        anchor={(
          <NativeButton ref={anchorRef} className="native-icon-action compact" type="button" title={pending ? '正在保存素材设置' : '更多素材操作'} aria-label={pending ? '正在保存素材设置' : '更多素材操作'} disabled={pending} aria-busy={pending} aria-expanded={open} data-dialog-escape={open ? 'local' : undefined} onClick={() => setOpen((value) => !value)}>
            <span>{pending ? '保存中…' : '更多'}</span>
          </NativeButton>
        )}
      >
        <header className="material-row-menu-header"><strong>素材操作</strong><NativeButton className="native-icon-action compact" aria-label="关闭素材操作" onClick={close}><NativeCloseIcon /></NativeButton></header>
        <div className="material-row-menu">
          <NativeButton type="button" disabled={pending} data-dialog-autofocus aria-label="编辑" onClick={() => run(onEdit)}><Pencil size={18} /><span>编辑</span></NativeButton>
          <NativeButton type="button" disabled={pending} aria-label={item.favorite ? '取消收藏' : '收藏'} onClick={() => run(onFavorite)}><Star size={18} /><span><strong>{item.favorite ? '取消收藏' : '收藏'}</strong>{item.favorite ? <small>已收藏</small> : null}</span></NativeButton>
          <NativeButton type="button" disabled={pending} aria-label={item.pinned ? '取消置顶' : '置顶'} onClick={() => run(onPin)}><Pin size={18} /><span>{item.pinned ? '取消置顶' : '置顶'}</span></NativeButton>
          <NativeButton className="native-button danger-text" type="button" disabled={pending} aria-label="删除" onClick={() => run(onDelete)}><Trash2 size={18} /><span><strong>删除</strong><small>移入回收站</small></span></NativeButton>
        </div>
      </NativePopover>
    </span>
  )
}

export type MaterialToolsPanelProps = {
  groups: MaterialGroup[]
  selectedGroupId: number | null
  selectedCount: number
  currentItemCount: number
  filteredItemCount: number
  statusOk: boolean
  busy: boolean
  searchTerm: string
  materialStatusFilter: MaterialStatusFilter
  materialTypeFilter: MaterialTypeFilter
  materialWeightFilter: MaterialWeightFilter
  materialCreatedWithinDays: number | null
  materialTagFilter: string
  materialTagOptions: string[]
  materialSourceFilter: string
  materialSourceOptions: string[]
  materialSortMode: MaterialSortMode
  fieldSchema: MaterialFieldSchema
  customFieldFilterText: string
  customFieldSortKey: string
  customFieldGroupBy: string
  moveTargetGroupId: number | null
  mergeTargetGroupId: number | null
  batchTagValue: string
  batchReplaceFind: string
  batchReplaceValue: string
  batchWeightValue: string
  moveNewGroupName: string
  onSearchTermChange: (value: string) => void
  onStatusFilterChange: (value: MaterialStatusFilter) => void
  onTypeFilterChange: (value: MaterialTypeFilter) => void
  onWeightFilterChange: (value: MaterialWeightFilter) => void
  onCreatedWithinDaysChange: (value: number | null) => void
  onTagFilterChange: (value: string) => void
  onSourceFilterChange: (value: string) => void
  onSortModeChange: (value: MaterialSortMode) => void
  onCustomFieldFilterTextChange: (value: string) => void
  onCustomFieldSortKeyChange: (value: string) => void
  onCustomFieldGroupByChange: (value: string) => void
  onManageCustomFields: () => void
  onExportCustomFields: () => void | Promise<void>
  onCopyGroup: () => void | Promise<void>
  onArchiveGroup: () => void | Promise<void>
  onMergeTargetGroupChange: (groupId: number | null) => void
  onMergeGroup: () => void | Promise<void>
  onSelectAllFiltered: () => void
  onRequestClearGroupItems: () => void
  onBatchUpdateItems: (enabled: boolean) => void | Promise<void>
  onMoveTargetGroupChange: (groupId: number | null) => void
  onMoveSelectedItems: () => void | Promise<void | MaterialMoveReceipt | null>
  onMoveNewGroupNameChange: (value: string) => void
  onMoveSelectedItemsToNewGroup: () => void | Promise<void | MaterialMoveReceipt | null>
  onBatchTagValueChange: (value: string) => void
  onTagSelectedItems: () => void | Promise<void>
  onBatchReplaceFindChange: (value: string) => void
  onBatchReplaceValueChange: (value: string) => void
  onBatchReplaceItems: () => void | Promise<void | { checkedCount: number; updatedCount?: number } | null>
  onBatchWeightValueChange: (value: string) => void
  onBatchUpdateItemWeights: () => void | Promise<void>
  onRequestBatchDeleteItems: () => void
  onClearSelectedItems: () => void
  onOpenGroup?: (groupId: number) => unknown
  onOpenTextImport?: () => unknown
}

/** 选择清空时一并卸载，成功自动关闭；失败或取消保留原有选择和字段。 */
function MaterialBatchActions({
  groups, selectedGroupId, selectedCount, busy, moveTargetGroupId, batchTagValue,
  onMoveTargetGroupChange, onBatchTagValueChange,
  onMoveSelectedItems, onTagSelectedItems, onNewGroup,
}: Pick<MaterialToolsPanelProps,
  | 'groups' | 'selectedGroupId' | 'selectedCount' | 'busy'
  | 'moveTargetGroupId' | 'batchTagValue'
  | 'onMoveTargetGroupChange' | 'onBatchTagValueChange'
  | 'onMoveSelectedItems' | 'onTagSelectedItems'
> & { onNewGroup: () => void }) {
  const [dialog, setDialog] = useState<'move' | 'tag' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = busy || saving
  const invalid = dialog === 'tag' ? !batchTagValue.trim() : moveTargetGroupId === null
  const title = dialog === 'tag' ? '批量编辑标签' : '移动素材'

  async function submit() {
    if (pending || invalid) return
    setSaving(true)
    setError('')
    try {
      await (dialog === 'tag' ? onTagSelectedItems() : onMoveSelectedItems())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作未完成，请重试。')
    } finally { setSaving(false) }
  }

  return <>
    <NativeButton className="native-action-button" disabled={busy} onClick={() => { setError(''); setDialog('tag') }}>编辑标签</NativeButton>
    <NativeButton className="native-action-button" disabled={busy} onClick={() => { setError(''); setDialog('move') }}>移动到其他库</NativeButton>
    {dialog ? <DialogPortal><NativeDialog
      className="material-batch-dialog workspace-form-dialog"
      data-batch-action={dialog}
      overlayClassName="workspace-form-dialog-overlay"
      label={title}
      title={title}
      aria-busy={pending}
      data-dialog-busy={pending}
      onClose={pending ? undefined : () => setDialog(null)}
      footer={(requestClose) => <>
        <NativeButton variant="primary" busy={saving} disabled={busy || invalid} aria-label={dialog === 'move' ? '确认移动' : undefined} onClick={submit}>{dialog === 'tag' ? '保存标签' : `移动${selectedCount}条素材`}</NativeButton>
        <NativeButton disabled={pending} onClick={requestClose}>取消</NativeButton>
      </>}
    >
      <div className="dialog-form-fields">
        <p className="workspace-dialog-note"><NativeAssetIcon asset={materialNote} size={14} />{dialog === 'tag' ? `将修改所选${selectedCount}条素材的标签。` : `将移动所选${selectedCount}条素材，保留内容、标签和来源。`}</p>
        {dialog === 'tag' ? <>
          <label><span>标签</span><NativeTextField aria-label="要添加的标签" title="多个标签用逗号或顿号分隔；保留已有标签，跳过复杂素材。" autoFocus value={batchTagValue} disabled={pending} onChange={(event) => onBatchTagValueChange(event.target.value)} /></label>
          <label><span>处理方式</span><NativeTextField value="添加到已有标签" readOnly /></label>
        </> : <>
          <label><span>目标素材库</span><NativeMenu autoFocus value={moveTargetGroupId ?? ''} disabled={pending} onChange={(event) => { const value = event.target.value; if (value === 'new') { onNewGroup(); return } onMoveTargetGroupChange(Number(value) || null) }}>
              <option value="">请选择素材库</option>
              {groups.filter((group) => group.id !== selectedGroupId).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              <option value="new">新建素材库…</option>
            </NativeMenu></label>
        </>}
        {error ? <p role="alert">{error}</p> : null}
      </div>
    </NativeDialog></DialogPortal> : null}
  </>
}

export function MaterialToolsPanel({
  groups,
  selectedGroupId,
  selectedCount,
  currentItemCount,
  filteredItemCount,
  statusOk,
  busy,
  searchTerm,
  materialStatusFilter,
  materialTypeFilter,
  materialWeightFilter,
  materialCreatedWithinDays,
  materialTagFilter,
  materialTagOptions,
  materialSourceFilter,
  materialSourceOptions,
  materialSortMode,
  fieldSchema,
  customFieldFilterText,
  customFieldSortKey,
  customFieldGroupBy,
  moveTargetGroupId,
  mergeTargetGroupId,
  batchTagValue,
  batchReplaceFind,
  batchReplaceValue,
  batchWeightValue,
  moveNewGroupName,
  onSearchTermChange,
  onStatusFilterChange,
  onTypeFilterChange,
  onWeightFilterChange,
  onCreatedWithinDaysChange,
  onTagFilterChange,
  onSourceFilterChange,
  onSortModeChange,
  onCustomFieldFilterTextChange,
  onCustomFieldSortKeyChange,
  onCustomFieldGroupByChange,
  onManageCustomFields,
  onExportCustomFields,
  onCopyGroup,
  onArchiveGroup,
  onMergeTargetGroupChange,
  onMergeGroup,
  onSelectAllFiltered,
  onRequestClearGroupItems,
  onBatchUpdateItems,
  onMoveTargetGroupChange,
  onMoveSelectedItems,
  onMoveNewGroupNameChange,
  onMoveSelectedItemsToNewGroup,
  onBatchTagValueChange,
  onTagSelectedItems,
  onBatchReplaceFindChange,
  onBatchReplaceValueChange,
  onBatchReplaceItems,
  onBatchWeightValueChange,
  onBatchUpdateItemWeights,
  onRequestBatchDeleteItems,
  onClearSelectedItems,
  onOpenGroup,
  onOpenTextImport,
}: MaterialToolsPanelProps) {
  const mobile = useMobileMaterialToolsLayout()
  const [toolsOpen, setToolsOpen] = useState(false)
  const [moveReceipt, setMoveReceipt] = useState<MaterialMoveReceipt | null>(null)
  const [batchPanel, setBatchPanel] = useState<'replace' | 'weight' | 'new' | null>(null)
  const [batchReceipt, setBatchReceipt] = useState<{ checkedCount: number; updatedCount?: number } | null>(null)
  const panel = selectedCount ? batchPanel : null
  const completed = !selectedCount ? batchReceipt : null
  const clearSelection = () => { setBatchPanel(null); setBatchReceipt(null); onClearSelectedItems() }

  async function moveSelected(toNewGroup = false) {
    const receipt = await (toNewGroup ? onMoveSelectedItemsToNewGroup() : onMoveSelectedItems())
    if (receipt) setMoveReceipt(receipt)
    return receipt
  }
  const openMovedGroup = (groupId: number) => { setMoveReceipt(null); void onOpenGroup?.(groupId) }

  async function replaceSelected() {
    const count = selectedCount
    const receipt = await onBatchReplaceItems()
    // 旧客户端没有计数回执时只说明处理数量，不猜测实际改写条数。
    if (receipt !== null) setBatchReceipt(receipt || { checkedCount: count })
    setBatchPanel(null)
  }
  const runTool = (action: () => void | Promise<void>) => {
    setToolsOpen(false)
    void action()
  }
  const tagFilterOptions: NativeSelectOption<string>[] = [
    { value: '', label: '全部标签' },
    ...materialTagOptions.map((tag) => ({ value: tag, label: `#${tag}` })),
  ]
  const sourceFilterOptions: NativeSelectOption<string>[] = [
    { value: '', label: '全部来源' },
    ...materialSourceOptions.map((source) => ({ value: source, label: source })),
  ]
  const activeFilterCount = [materialStatusFilter !== 'all', materialTypeFilter !== 'all', materialWeightFilter !== 'all', materialCreatedWithinDays !== null, Boolean(materialTagFilter), Boolean(materialSourceFilter), materialSortMode !== DEFAULT_MATERIAL_SORT_MODE, Boolean(customFieldFilterText), Boolean(customFieldSortKey), Boolean(customFieldGroupBy)].filter(Boolean).length
  // 桌面与手机共用操作区，避免 Sheet 遗漏清空入口或重置规则不一致。
  const filterActions = <>
    <NativeButton variant="primary" onClick={() => setToolsOpen(false)}>应用筛选</NativeButton>
    <NativeButton onClick={() => { onStatusFilterChange('all'); onTypeFilterChange('all'); onWeightFilterChange('all'); onCreatedWithinDaysChange(null); onTagFilterChange(''); onSourceFilterChange(''); onSortModeChange(DEFAULT_MATERIAL_SORT_MODE); onCustomFieldFilterTextChange(''); onCustomFieldSortKeyChange(''); onCustomFieldGroupByChange('') }}>清空</NativeButton>
  </>
  const toolsTrigger = (
    <NativeButton className="native-action-button material-tools-trigger" type="button" aria-expanded={toolsOpen} onClick={() => setToolsOpen((value) => !value)}>
      <SlidersHorizontal size={16} />
      <span>筛选与库操作{activeFilterCount ? ` · ${activeFilterCount}` : ''}</span>
    </NativeButton>
  )
  const toolsPanel = (
    <div className="material-filter-content">
      <div className="material-filter-primary-fields">
        <NativeSelectField
          className="material-filter-field"
          label="时间范围"
          onChange={(value) => onCreatedWithinDaysChange(value === 'all' ? null : Number(value))}
          options={[{ value: 'all', label: '全部时间' }, ...[7, 30, 90].map((days) => ({ value: String(days), label: `最近${days}天` }))]}
          selectClassName="filter-select"
          value={materialCreatedWithinDays === null ? 'all' : String(materialCreatedWithinDays)}
        />
        <NativeSelectField
          className="material-filter-field"
          label="素材类型"
          onChange={onTypeFilterChange}
          options={materialTypeOptions}
          selectClassName="filter-select"
          title="素材类型"
          value={materialTypeFilter}
        />
        <NativeSelectField
          className="material-filter-field"
          label="标签"
          onChange={onTagFilterChange}
          options={tagFilterOptions}
          selectClassName="filter-select"
          title="标签筛选"
          value={materialTagFilter}
        />
      </div>
      <div className="button-row material-filter-actions">{filterActions}</div>
      <details className="material-filter-advanced">
        <summary>高级筛选与库操作</summary>
            <div className="material-tools-disclosure-panel">

        <NativeSelectField
          className="material-filter-field"
          label="状态"
          onChange={onStatusFilterChange}
          options={materialStatusOptions}
          selectClassName="filter-select"
          title="启用状态"
          value={materialStatusFilter}
        />

        <NativeSelectField
          className="material-filter-field"
          label="权重"
          onChange={onWeightFilterChange}
          options={materialWeightOptions}
          selectClassName="filter-select"
          title="权重筛选"
          value={materialWeightFilter}
        />

        <NativeSelectField
          className="material-filter-field"
          label="来源"
          onChange={onSourceFilterChange}
          options={sourceFilterOptions}
          selectClassName="filter-select"
          title="导入来源筛选"
          value={materialSourceFilter}
        />
        <NativeSelectField
          className="material-filter-field"
          label="排序"
          onChange={onSortModeChange}
          options={materialSortOptions}
          selectClassName="filter-select"
          title="排序"
          value={materialSortMode}
        />
        {fieldSchema.fields.length ? (
          <>
            <NativeTextField
              className="material-filter-field"
              value={customFieldFilterText}
              onChange={(event) => onCustomFieldFilterTextChange(event.target.value)}
              placeholder="难度=困难, 耗时<=30"
              title="自定义字段筛选"
            />
            <NativeMenu value={customFieldSortKey} onChange={(event) => onCustomFieldSortKeyChange(event.target.value)} title="自定义字段排序">
              <option value="">字段排序</option>
              {fieldSchema.fields.filter((field) => field.sortable !== false).flatMap((field) => [
                <option key={`${field.id}:asc`} value={`${field.id}:asc`}>{field.name} · 升序</option>,
                <option key={`${field.id}:desc`} value={`${field.id}:desc`}>{field.name} · 降序</option>,
              ])}
            </NativeMenu>
            <NativeMenu value={customFieldGroupBy} onChange={(event) => onCustomFieldGroupByChange(event.target.value)} title="自定义字段分组">
              <option value="">字段分组</option>
              {fieldSchema.fields.filter((field) => field.groupable !== false).map((field) => <option key={field.id} value={field.id}>{field.name}</option>)}
            </NativeMenu>
          </>
        ) : null}
        <NativeButton className="native-action-button" onClick={() => runTool(onManageCustomFields)} disabled={!selectedGroupId || busy}>
          <Braces size={17} /><span>自定义字段</span>
        </NativeButton>
        <NativeButton className="native-action-button" onClick={() => runTool(onExportCustomFields)} disabled={!selectedGroupId || busy || !currentItemCount}>
          <Download size={17} /><span>导出字段</span>
        </NativeButton>
        <NativeButton
          className="native-action-button"
          onClick={() => runTool(onSelectAllFiltered)}
          disabled={!filteredItemCount}
        >
          <Check size={17} />
          <span>全选</span>
        </NativeButton>
        <NativeButton
          className="native-action-button"
          onClick={() => runTool(onCopyGroup)}
          disabled={!selectedGroupId || !statusOk || busy}
        >
          <Copy size={17} />
          <span>复制库</span>
        </NativeButton>
        <NativeMenu
          value={mergeTargetGroupId ?? ''}
          onChange={
            (event) => onMergeTargetGroupChange(Number(event.target.value) || null)}
          disabled={!selectedGroupId || busy}
          title="合并到素材库"
        >
          <option value="">合并到</option>
          {groups
            .filter((group) => group.id !== selectedGroupId)
            .map((group) => (
              <option value={group.id} key={group.id}>
                {group.name}
              </option>
            ))}
        </NativeMenu>
        <NativeButton
          className="native-action-button"
          onClick={() => runTool(onMergeGroup)}
          disabled={!selectedGroupId || mergeTargetGroupId === null || busy}
        >
          <GitMerge size={17} />
          <span>合并</span>
        </NativeButton>
        <NativeButton
          className="native-action-button danger-text"
          onClick={() => runTool(onArchiveGroup)}
          disabled={!selectedGroupId || !statusOk || busy}
        >
          <Archive size={17} />
          <span>归档</span>
        </NativeButton>
        <NativeButton
          className="native-icon-action danger"
          title={selectedCount ? `删除已选 ${selectedCount} 条素材` : '清空当前素材库'}
          onClick={() => runTool(onRequestClearGroupItems)}
          disabled={!statusOk || busy || currentItemCount === 0}
        >
          <Trash2 size={18} />
        </NativeButton>
    {onOpenTextImport ? <NativeButton onClick={() => runTool(() => { void onOpenTextImport() })}>导入文本/表格</NativeButton> : null}
            </div>
      </details>
    </div>
  )

  return (
    <>
      {completed ? <div className="material-batch-completion" role="status">
        <strong>批量替换完成</strong>
        <small>{completed.updatedCount === undefined ? `已处理 ${completed.checkedCount} 条所选素材。` : `已检查 ${completed.checkedCount} 条，更新 ${completed.updatedCount} 条。`}</small>
      </div> : null}
      <div className="list-tools">
        <BufferedSearchField
          fieldClassName="search-box"
          value={searchTerm}
          onValueChange={onSearchTermChange}
          aria-label="搜索素材"
          placeholder="搜索素材"
        />
        {mobile ? (
          <>
            {toolsTrigger}
            {toolsOpen ? (
              <DialogPortal>
                <NativeSheet
                  className="material-tools-sheet"
                  label="筛选与素材库操作"
                  overlayClassName="material-tools-sheet-overlay"
                  title="筛选与库操作"
                  onClose={() => setToolsOpen(false)}
                >
                  {toolsPanel}
                </NativeSheet>
              </DialogPortal>
            ) : null}
          </>
        ) : (
          <>
            {toolsTrigger}
            {toolsOpen ? <DialogPortal><NativeDialog
              className="history-filter-dialog workspace-form-dialog"
              data-material-filter
              overlayClassName="workspace-form-dialog-overlay"
              label="筛选与素材库操作"
              title="筛选条件"
              onClose={() => setToolsOpen(false)}
            >{toolsPanel}</NativeDialog></DialogPortal> : null}
          </>
        )}
      </div>

      {selectedCount ? (
        <div className="material-batch-workspace">
          {panel && panel !== 'new' ? <section className="material-batch-panel" aria-label={panel === 'replace' ? '批量替换文本' : '批量设置权重'}>
            <strong>已选 {selectedCount} 条素材</strong>
            <small>{panel === 'replace' ? '替换仅作用于已选文本素材。' : '权重用于参与随机时的选择比例。'}</small>
            <div className="material-batch-fields">
              {panel === 'replace' ? <>
                <label><span>查找</span><NativeTextField value={batchReplaceFind} onChange={(event) => onBatchReplaceFindChange(event.target.value)} title="批量查找文本" disabled={busy} autoFocus /></label>
                <label><span>替换为</span><NativeTextField value={batchReplaceValue} onChange={(event) => onBatchReplaceValueChange(event.target.value)} title="批量替换文本" disabled={busy} /></label>
              </> : <label><span>权重</span><NativeTextField type="number" min={0} step={0.1} value={batchWeightValue} onChange={(event) => onBatchWeightValueChange(event.target.value)} title="批量设置权重" disabled={busy} autoFocus /></label>}
            </div>
            <div className="button-row">
              <NativeButton variant="primary" onClick={panel === 'replace' ? replaceSelected : onBatchUpdateItemWeights} disabled={busy || (panel === 'replace' ? !batchReplaceFind.trim() : !batchWeightValue.trim() || !Number.isFinite(Number(batchWeightValue)) || Number(batchWeightValue) < 0)}>{panel === 'replace' ? '替换' : '权重'}</NativeButton>
              {panel === 'replace' ? <NativeButton disabled={busy} onClick={clearSelection}>取消选择</NativeButton> : null}
            </div>
          </section> : null}
          <div className="batch-tools">
            <strong>已选 {selectedCount} 条</strong>
            <div className="button-row">
            <MaterialBatchActions
              groups={groups} selectedGroupId={selectedGroupId} selectedCount={selectedCount} busy={busy}
              moveTargetGroupId={moveTargetGroupId} batchTagValue={batchTagValue}
              onMoveTargetGroupChange={onMoveTargetGroupChange} onBatchTagValueChange={onBatchTagValueChange}
              onMoveSelectedItems={() => moveSelected()} onTagSelectedItems={onTagSelectedItems}
              onNewGroup={() => setBatchPanel('new')}
            />
            <NativeButton
              className="native-action-button danger-text"
              onClick={onRequestBatchDeleteItems}
              disabled={busy}
            >
              <span>移入回收站</span>
            </NativeButton>
            <NativeMenu value="" aria-label="更多批量操作" disabled={busy} onChange={(event) => { const value = event.target.value; setBatchReceipt(null); if (value === 'enabled' || value === 'disabled') { void onBatchUpdateItems(value === 'enabled'); return } if (value === 'clear') clearSelection(); else if (value === 'replace' || value === 'weight' || value === 'new') setBatchPanel(value) }}>
              <option value="">更多操作</option><option value="replace">批量替换文本</option><option value="weight">批量设置权重</option><option value="new">移动到新素材库</option><option value="enabled">启用所选</option><option value="disabled">停用所选</option><option value="clear">取消选择</option>
            </NativeMenu>
            </div>
          </div>
        </div>
      ) : null}
      {/* 保留底层移动弹窗，取消新建后仍可选择已有库；提交继续走一次原子移动。 */}
      {panel === 'new' ? <MaterialLibraryCreateDialog
        name={moveNewGroupName}
        onNameChange={onMoveNewGroupNameChange}
        onCreate={async () => Boolean(await moveSelected(true))}
        onClose={() => setBatchPanel(null)}
        busy={busy}
        disabled={!statusOk}
        submitLabel="创建并移动"
        description={`将所选 ${selectedCount} 条素材移动到新素材库，保留内容、标签和来源。`}
      /> : null}
      {moveReceipt ? <DialogPortal><NativeDialog className="material-batch-dialog workspace-form-dialog material-move-receipt" overlayClassName="workspace-form-dialog-overlay" label="移动完成" title="移动完成" onClose={() => setMoveReceipt(null)} footer={<><NativeButton variant="primary" onClick={() => openMovedGroup(moveReceipt.source.id)}>查看原素材库</NativeButton>{onOpenGroup ? <NativeButton onClick={() => openMovedGroup(moveReceipt.target.id)}>查看目标素材库</NativeButton> : null}</>}>
        <div className="dialog-form-fields">
          <p className="workspace-dialog-note"><Check size={14} aria-hidden="true" />{moveReceipt.count}条素材已从“{moveReceipt.source.name}”移动到“{moveReceipt.target.name}”。</p>
          <table className="material-move-receipt-table"><thead><tr><th>素材库</th><th>移动前</th><th>移动后</th></tr></thead><tbody>
            <tr><td>{moveReceipt.source.name}</td><td>{moveReceipt.source.itemCount + moveReceipt.count}条</td><td>{moveReceipt.source.itemCount}条</td></tr>
            <tr><td>{moveReceipt.target.name}</td><td>{moveReceipt.target.itemCount - moveReceipt.count}条</td><td>{moveReceipt.target.itemCount}条</td></tr>
          </tbody></table>
        </div>
      </NativeDialog></DialogPortal> : null}
      {completed ? <footer className="material-batch-result-footer"><NativeButton variant="primary" onClick={() => setBatchReceipt(null)}>返回素材</NativeButton></footer> : null}
    </>
  )
}