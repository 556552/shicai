import { Archive, Braces, Check, Copy, Download, GitMerge, Layers, MoreHorizontal, Pencil, Pin, Plus, Replace, SlidersHorizontal, Star, Trash2, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import materialNote from '../assets/dialogs/connection-note.svg'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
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
import { MOBILE_CHROME_QUERY, useMobileTabBarLayout } from './useAppEnvironment'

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
  description: ReactNode
  onClose: () => void
  title: ReactNode
}

export function MaterialLibraryDialog({
  busy,
  children,
  description,
  onClose,
  title,
}: MaterialLibraryDialogProps) {
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  return (
    <DialogPortal>
      <section
        className="material-library-dialog-overlay"
        role="dialog"
        aria-modal={!leaveWorkspaceChrome}
        {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
        aria-label="素材库内容"
        aria-busy={busy}
        data-dialog-busy={busy ? 'true' : undefined}
        onMouseDown={
          (event) => {
          if (!busy && event.target === event.currentTarget) onClose()
        }}
      >
        <div className="material-library-dialog">
          <header className="material-library-dialog-header">
            <div>
              <span className="eyebrow">素材库内容</span>
              <strong>{title}</strong>
              <small>{description}</small>
            </div>
            <NativeButton
              className="native-icon-action"
              type="button"
              title="关闭"
              aria-label="关闭素材库内容"
              onClick={onClose}
              disabled={busy}
            >
              <X size={20} />
            </NativeButton>
          </header>
          <div className="material-library-dialog-body">{children}</div>
        </div>
      </section>
    </DialogPortal>
  )
}

export function MaterialRowActions({
  item,
  onDelete,
  onEdit,
  onFavorite,
  onPin,
}: {
  item: MaterialItem
  onDelete: () => void
  onEdit: () => void
  onFavorite: () => void
  onPin: () => void
}) {
  const [open, setOpen] = useState(false)
  const run = (action: () => void) => {
    setOpen(false)
    action()
  }

  return (
    <span className="material-row-menu-anchor" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <NativePopover
        open={open}
        placement="bottom-end"
        aria-label="素材操作"
        anchor={(
          <NativeButton className="native-icon-action compact" type="button" title="更多素材操作" aria-label="更多素材操作" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <MoreHorizontal size={16} />
          </NativeButton>
        )}
      >
        <div className="material-row-menu">
          <NativeButton type="button" onClick={() => run(onEdit)}><Pencil size={15} /><span>编辑</span></NativeButton>
          <NativeButton type="button" onClick={() => run(onFavorite)}><Star size={15} fill={item.favorite ? 'currentColor' : 'none'} /><span>{item.favorite ? '取消收藏' : '收藏'}</span></NativeButton>
          <NativeButton type="button" onClick={() => run(onPin)}><Pin size={15} fill={item.pinned ? 'currentColor' : 'none'} /><span>{item.pinned ? '取消置顶' : '置顶'}</span></NativeButton>
          <NativeButton className="danger-text" type="button" onClick={() => run(onDelete)}><Trash2 size={15} /><span>删除</span></NativeButton>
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
  onMoveSelectedItems: () => void | Promise<void>
  onMoveNewGroupNameChange: (value: string) => void
  onMoveSelectedItemsToNewGroup: () => void | Promise<void>
  onBatchTagValueChange: (value: string) => void
  onTagSelectedItems: () => void | Promise<void>
  onBatchReplaceFindChange: (value: string) => void
  onBatchReplaceValueChange: (value: string) => void
  onBatchReplaceItems: () => void | Promise<void>
  onBatchWeightValueChange: (value: string) => void
  onBatchUpdateItemWeights: () => void | Promise<void>
  onRequestBatchDeleteItems: () => void
  onClearSelectedItems: () => void
}

/** 选择清空时一并卸载，成功自动关闭；失败或取消保留原有选择和字段。 */
function MaterialBatchActions({
  groups, selectedGroupId, selectedCount, busy, moveTargetGroupId, moveNewGroupName, batchTagValue,
  onMoveTargetGroupChange, onMoveNewGroupNameChange, onBatchTagValueChange,
  onMoveSelectedItems, onMoveSelectedItemsToNewGroup, onTagSelectedItems,
}: Pick<MaterialToolsPanelProps,
  | 'groups' | 'selectedGroupId' | 'selectedCount' | 'busy'
  | 'moveTargetGroupId' | 'moveNewGroupName' | 'batchTagValue'
  | 'onMoveTargetGroupChange' | 'onMoveNewGroupNameChange' | 'onBatchTagValueChange'
  | 'onMoveSelectedItems' | 'onMoveSelectedItemsToNewGroup' | 'onTagSelectedItems'
>) {
  const [dialog, setDialog] = useState<'move' | 'tag' | null>(null)
  const [moveMode, setMoveMode] = useState<'existing' | 'new'>('existing')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = busy || saving
  const invalid = dialog === 'tag' ? !batchTagValue.trim()
    : moveMode === 'new' ? !moveNewGroupName.trim() : moveTargetGroupId === null

  async function submit() {
    if (pending || invalid) return
    setSaving(true)
    setError('')
    try {
      await (dialog === 'tag' ? onTagSelectedItems()
        : moveMode === 'new' ? onMoveSelectedItemsToNewGroup() : onMoveSelectedItems())
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作未完成，请重试。')
    } finally { setSaving(false) }
  }

  return <>
    <NativeButton className="native-action-button" disabled={busy} onClick={() => { setError(''); setDialog('move') }}><Layers size={17} /><span>移动到其他库</span></NativeButton>
    <NativeButton className="native-action-button" disabled={busy} onClick={() => { setError(''); setDialog('tag') }}><Plus size={17} /><span>编辑标签</span></NativeButton>
    {dialog ? <DialogPortal><NativeDialog
      className="material-batch-dialog workspace-form-dialog"
      overlayClassName="workspace-form-dialog-overlay"
      label={dialog === 'tag' ? '批量编辑标签' : '移动素材'}
      title={dialog === 'tag' ? '批量编辑标签' : '移动素材'}
      aria-busy={pending}
      onClose={pending ? undefined : () => setDialog(null)}
      footer={<>
        <NativeButton variant="primary" busy={saving} disabled={busy || invalid} aria-label={dialog === 'move' ? '确认移动' : undefined} onClick={submit}>{dialog === 'tag' ? '保存标签' : `移动${selectedCount}条素材`}</NativeButton>
        <NativeButton disabled={pending} onClick={() => setDialog(null)}>取消</NativeButton>
      </>}
    >
      <div className="dialog-form-fields">
        <p className="workspace-dialog-note"><NativeAssetIcon asset={materialNote} size={14} />{dialog === 'tag' ? `将修改所选${selectedCount}条素材的标签。` : `将移动所选${selectedCount}条素材，保留内容、标签和来源。`}</p>
        {dialog === 'tag' ? <>
          <label><span>标签</span><NativeTextField aria-label="要添加的标签" autoFocus value={batchTagValue} disabled={pending} onChange={(event) => onBatchTagValueChange(event.target.value)} /></label>
          <label><span>处理方式</span><NativeTextField value="添加到已有标签" readOnly /></label>
          <p className="helper-text">多个标签用逗号或顿号分隔；保留已有标签，跳过复杂素材。</p>
        </> : <>
          <label><span>目标素材库</span><NativeMenu autoFocus value={moveMode === 'new' ? 'new' : moveTargetGroupId ?? ''} disabled={pending} onChange={(event) => { const value = event.target.value; setMoveMode(value === 'new' ? 'new' : 'existing'); if (value !== 'new') onMoveTargetGroupChange(Number(value) || null) }}>
              <option value="">请选择素材库</option>
              {groups.filter((group) => group.id !== selectedGroupId).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              <option value="new">新建素材库…</option>
            </NativeMenu></label>
          {moveMode === 'new' ? <label><span>新素材库名称</span><NativeTextField autoFocus value={moveNewGroupName} disabled={pending} onChange={(event) => onMoveNewGroupNameChange(event.target.value)} /></label> : null}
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
}: MaterialToolsPanelProps) {
  const mobile = useMobileMaterialToolsLayout()
  const [toolsOpen, setToolsOpen] = useState(false)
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
    <NativeButton variant="primary" onClick={() => setToolsOpen(false)}>完成筛选</NativeButton>
    <NativeButton onClick={() => { onStatusFilterChange('all'); onTypeFilterChange('all'); onWeightFilterChange('all'); onCreatedWithinDaysChange(null); onTagFilterChange(''); onSourceFilterChange(''); onSortModeChange(DEFAULT_MATERIAL_SORT_MODE); onCustomFieldFilterTextChange(''); onCustomFieldSortKeyChange(''); onCustomFieldGroupByChange('') }}>清空</NativeButton>
  </>
  const toolsTrigger = (
    <NativeButton className="native-action-button" type="button" aria-expanded={toolsOpen} onClick={() => setToolsOpen((value) => !value)}>
      <SlidersHorizontal size={16} />
      <span>筛选与库操作{activeFilterCount ? ` · ${activeFilterCount}` : ''}</span>
    </NativeButton>
  )
  const toolsPanel = (
            <div className="material-tools-disclosure-panel">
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
          label="状态"
          onChange={onStatusFilterChange}
          options={materialStatusOptions}
          selectClassName="filter-select"
          title="启用状态"
          value={materialStatusFilter}
        />
        <NativeSelectField
          className="material-filter-field"
          label="类型"
          onChange={onTypeFilterChange}
          options={materialTypeOptions}
          selectClassName="filter-select"
          title="素材类型"
          value={materialTypeFilter}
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
          label="标签"
          onChange={onTagFilterChange}
          options={tagFilterOptions}
          selectClassName="filter-select"
          title="标签筛选"
          value={materialTagFilter}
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
            </div>
  )

  return (
    <>
      <div className="list-tools">
        <BufferedSearchField
          fieldClassName="search-box"
          value={searchTerm}
          onValueChange={onSearchTermChange}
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
                  footer={filterActions}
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
              overlayClassName="workspace-form-dialog-overlay"
              label="筛选与素材库操作"
              title="筛选条件"
              description="筛选条件即时生效，可继续调整或清空条件。"
              onClose={() => setToolsOpen(false)}
              footer={filterActions}
            >{toolsPanel}</NativeDialog></DialogPortal> : null}
          </>
        )}
      </div>

      {selectedCount ? (
        <div className="batch-tools">
          <strong>已选 {selectedCount} 条</strong>
          <div className="button-row">
            <NativeButton className="native-action-button" onClick={
              () => void onBatchUpdateItems(true)} disabled={busy}>
              <Check size={17} />
              <span>启用</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={
              () => void onBatchUpdateItems(false)} disabled={busy}>
              <X size={17} />
              <span>停用</span>
            </NativeButton>
            <MaterialBatchActions
              groups={groups} selectedGroupId={selectedGroupId} selectedCount={selectedCount} busy={busy}
              moveTargetGroupId={moveTargetGroupId} moveNewGroupName={moveNewGroupName} batchTagValue={batchTagValue}
              onMoveTargetGroupChange={onMoveTargetGroupChange} onMoveNewGroupNameChange={onMoveNewGroupNameChange} onBatchTagValueChange={onBatchTagValueChange}
              onMoveSelectedItems={onMoveSelectedItems} onMoveSelectedItemsToNewGroup={onMoveSelectedItemsToNewGroup} onTagSelectedItems={onTagSelectedItems}
            />
            <NativeTextField
              className="native-inline-input tag-input"
              value={batchReplaceFind}
              onChange={
                (event) => onBatchReplaceFindChange(event.target.value)}
              placeholder="查找"
              title="批量查找文本"
            />
            <NativeTextField
              className="native-inline-input tag-input"
              value={batchReplaceValue}
              onChange={
                (event) => onBatchReplaceValueChange(event.target.value)}
              placeholder="替换为"
              title="批量替换文本"
            />
            <NativeButton
              className="native-action-button"
              onClick={onBatchReplaceItems}
              disabled={!batchReplaceFind || busy}
            >
              <Replace size={17} />
              <span>替换</span>
            </NativeButton>
            <NativeTextField
              className="native-inline-input weight-edit"
              type="number"
              min={0}
              step={0.1}
              value={batchWeightValue}
              onChange={
                (event) => onBatchWeightValueChange(event.target.value)}
              placeholder="权重"
              title="批量设置权重"
            />
            <NativeButton
              className="native-action-button"
              onClick={onBatchUpdateItemWeights}
              disabled={!batchWeightValue.trim() || busy}
            >
              <SlidersHorizontal size={17} />
              <span>权重</span>
            </NativeButton>
            <NativeButton
              className="native-action-button danger-text"
              onClick={onRequestBatchDeleteItems}
              disabled={busy}
            >
              <Trash2 size={17} />
              <span>删除</span>
            </NativeButton>
            <NativeButton className="native-icon-action" title="取消选择" onClick={onClearSelectedItems}>
              <X size={17} />
            </NativeButton>
          </div>
        </div>
      ) : null}
    </>
  )
}