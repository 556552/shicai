import { Check, Layers, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import type {
  MaterialGroup,
  MaterialSortMode,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialWeightFilter,
} from './appSupport'
import {
  LibrarySidebar,
  NativeButton,
  NativeMenu,
  NativeSelectField,
  NativeTextField,
  type NativeSelectOption
} from '../ui/native'

const materialStatusOptions: NativeSelectOption<MaterialStatusFilter>[] = [
  { value: 'all', label: '全部状态' },
  { value: 'enabled', label: '仅启用' },
  { value: 'disabled', label: '仅停用' },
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
  { value: 'updated_desc', label: '最近更新' },
  { value: 'created_desc', label: '最近添加' },
  { value: 'weight_desc', label: '权重高到低' },
  { value: 'weight_asc', label: '权重低到高' },
  { value: 'type_asc', label: '按类型' },
]

export type MaterialGroupPanelProps = {
  groups: MaterialGroup[]
  selectedGroupId: number | null
  navigation?: ReactNode
  footer?: ReactNode
  showGroupList?: boolean
  newGroupName: string
  renamingGroupId: number | null
  renameValue: string
  statusOk: boolean
  busy: boolean
  onNewGroupNameChange: (value: string) => void
  onCreateGroup: () => void | Promise<void>
  onSelectGroup: (groupId: number) => void | boolean | Promise<void | boolean>
  onStartRename: (group: MaterialGroup) => void
  onRenameValueChange: (value: string) => void
  onRenameGroup: () => void | Promise<void>
  onCancelRename: () => void
  onRequestDeleteGroup: (group: MaterialGroup) => void
}

export function MaterialGroupPanel({
  groups,
  selectedGroupId,
  navigation,
  footer,
  showGroupList = true,
  newGroupName,
  renamingGroupId,
  renameValue,
  statusOk,
  busy,
  onNewGroupNameChange,
  onCreateGroup,
  onSelectGroup,
  onStartRename,
  onRenameValueChange,
  onRenameGroup,
  onCancelRename,
  onRequestDeleteGroup,
}: MaterialGroupPanelProps) {
  function handleGroupListKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (renamingGroupId !== null) return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const listElement = event.currentTarget
    const buttons = Array.from(
      listElement.querySelectorAll<HTMLButtonElement>('.group-main[data-group-id]'),
    ).filter((button) => !button.disabled)
    if (!buttons.length) return

    const focusedIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const selectedIndex = buttons.findIndex((button) => Number(button.dataset.groupId) === selectedGroupId)
    let nextIndex = focusedIndex >= 0 ? focusedIndex : selectedIndex

    if (nextIndex < 0) {
      nextIndex = event.key === 'ArrowUp' || event.key === 'End' ? buttons.length - 1 : 0
    } else {
      if (event.key === 'ArrowDown') nextIndex = Math.min(buttons.length - 1, nextIndex + 1)
      if (event.key === 'ArrowUp') nextIndex = Math.max(0, nextIndex - 1)
      if (event.key === 'Home') nextIndex = 0
      if (event.key === 'End') nextIndex = buttons.length - 1
    }

    event.preventDefault()
    const nextButton = buttons[nextIndex]
    listElement.focus()
    const nextGroupId = Number(nextButton.dataset.groupId)
    if (Number.isFinite(nextGroupId)) void onSelectGroup(nextGroupId)
  }

  return (
    <LibrarySidebar className="panel group-panel" aria-label="素材库">
      {navigation}
      {showGroupList ? (
        <>
          <div className="panel-heading">
            <div>
              <span className="eyebrow">素材库</span>
              <strong>{groups.length}</strong>
            </div>
            <Layers size={18} />
          </div>

          <div className="group-create">
            <NativeTextField
              value={newGroupName}
              onChange={(event) => onNewGroupNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void onCreateGroup()
              }}
              placeholder="新素材库"
              disabled={!statusOk || busy}
            />
            <NativeButton className="native-icon-action primary" title="新增素材库" onClick={onCreateGroup}>
              <Plus size={18} />
            </NativeButton>
          </div>

          <div className="group-list" aria-label="素材库列表" onKeyDown={handleGroupListKeyDown} tabIndex={0}>
            {groups.map((group) => {
              const active = group.id === selectedGroupId

              return (
                <div
                  className={active ? 'group-row ambient-group-row active' : 'group-row ambient-group-row'}
                  key={group.id}
                >
                  {renamingGroupId === group.id ? (
                    <NativeTextField
                      className="native-inline-input"
                      value={renameValue}
                      onChange={(event) => onRenameValueChange(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void onRenameGroup()
                        if (event.key === 'Escape') onCancelRename()
                      }}
                      autoFocus
                    />
                  ) : (
                    <NativeButton
                      className="group-main"
                      data-group-id={group.id}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => void onSelectGroup(group.id)}
                      disabled={busy}
                    >
                      <span>{group.name}</span>
                      <small>{group.itemCount}</small>
                    </NativeButton>
                  )}

                  <div className="row-actions">
                    {renamingGroupId === group.id ? (
                      <>
                        <NativeButton className="native-icon-action compact" title="保存" onClick={onRenameGroup}>
                          <Check size={15} />
                        </NativeButton>
                        <NativeButton
                          className="native-icon-action compact"
                          title="取消"
                          onClick={onCancelRename}
                        >
                          <X size={15} />
                        </NativeButton>
                      </>
                    ) : (
                      <>
                        <NativeButton
                          className="native-icon-action compact"
                          title="重命名"
                          onClick={() => onStartRename(group)}
                        >
                          <Pencil size={15} />
                        </NativeButton>
                        <NativeButton
                          className="native-icon-action compact danger"
                          title="删除"
                          disabled={busy}
                          onClick={() => onRequestDeleteGroup(group)}
                        >
                          <Trash2 size={15} />
                        </NativeButton>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : null}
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
  return (
    <section
      className="material-library-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="素材库内容"
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
      onMouseDown={(event) => {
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
  materialTagFilter: string
  materialTagOptions: string[]
  materialSortMode: MaterialSortMode
  moveTargetGroupId: number | null
  batchTagValue: string
  onSearchTermChange: (value: string) => void
  onStatusFilterChange: (value: MaterialStatusFilter) => void
  onTypeFilterChange: (value: MaterialTypeFilter) => void
  onWeightFilterChange: (value: MaterialWeightFilter) => void
  onTagFilterChange: (value: string) => void
  onSortModeChange: (value: MaterialSortMode) => void
  onSelectAllFiltered: () => void
  onRequestClearGroupItems: () => void
  onBatchUpdateItems: (enabled: boolean) => void | Promise<void>
  onMoveTargetGroupChange: (groupId: number | null) => void
  onMoveSelectedItems: () => void | Promise<void>
  onBatchTagValueChange: (value: string) => void
  onTagSelectedItems: () => void | Promise<void>
  onRequestBatchDeleteItems: () => void
  onClearSelectedItems: () => void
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
  materialTagFilter,
  materialTagOptions,
  materialSortMode,
  moveTargetGroupId,
  batchTagValue,
  onSearchTermChange,
  onStatusFilterChange,
  onTypeFilterChange,
  onWeightFilterChange,
  onTagFilterChange,
  onSortModeChange,
  onSelectAllFiltered,
  onRequestClearGroupItems,
  onBatchUpdateItems,
  onMoveTargetGroupChange,
  onMoveSelectedItems,
  onBatchTagValueChange,
  onTagSelectedItems,
  onRequestBatchDeleteItems,
  onClearSelectedItems,
}: MaterialToolsPanelProps) {
  const tagFilterOptions: NativeSelectOption<string>[] = [
    { value: '', label: '全部标签' },
    ...materialTagOptions.map((tag) => ({ value: tag, label: `#${tag}` })),
  ]

  return (
    <>
      <div className="list-tools">
        <label className="search-box">
          <Search size={17} />
          <NativeTextField
            value={searchTerm}
            onChange={(event) => onSearchTermChange(event.target.value)}
            placeholder="搜索素材"
          />
        </label>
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
          label="排序"
          onChange={onSortModeChange}
          options={materialSortOptions}
          selectClassName="filter-select"
          title="排序"
          value={materialSortMode}
        />
        <NativeButton
          className="native-action-button"
          onClick={onSelectAllFiltered}
          disabled={!filteredItemCount}
        >
          <Check size={17} />
          <span>全选</span>
        </NativeButton>
        <NativeButton
          className="native-icon-action danger"
          title={selectedCount ? `删除已选 ${selectedCount} 条素材` : '清空当前素材库'}
          onClick={onRequestClearGroupItems}
          disabled={!statusOk || busy || currentItemCount === 0}
        >
          <Trash2 size={18} />
        </NativeButton>
      </div>

      {selectedCount ? (
        <div className="batch-tools">
          <strong>已选 {selectedCount} 条</strong>
          <div className="button-row">
            <NativeButton className="native-action-button" onClick={() => void onBatchUpdateItems(true)} disabled={busy}>
              <Check size={17} />
              <span>启用</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={() => void onBatchUpdateItems(false)} disabled={busy}>
              <X size={17} />
              <span>停用</span>
            </NativeButton>
            <NativeMenu
              value={moveTargetGroupId ?? ''}
              onChange={(event) => onMoveTargetGroupChange(Number(event.target.value) || null)}
            >
              <option value="">移动到</option>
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
              onClick={onMoveSelectedItems}
              disabled={moveTargetGroupId === null || busy}
            >
              <Layers size={17} />
              <span>移动</span>
            </NativeButton>
            <NativeTextField
              className="native-inline-input tag-input"
              value={batchTagValue}
              onChange={(event) => onBatchTagValueChange(event.target.value)}
              placeholder="标签"
              title="给已选文本素材批量打标签"
            />
            <NativeButton
              className="native-action-button"
              onClick={onTagSelectedItems}
              disabled={!batchTagValue.trim() || busy}
            >
              <Plus size={17} />
              <span>打标签</span>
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
