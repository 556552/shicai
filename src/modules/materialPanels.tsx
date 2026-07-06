import { Archive, Check, Copy, FolderPlus, GitMerge, Layers, Plus, Replace, SlidersHorizontal, Trash2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type {
  MaterialGroup,
  MaterialSortMode,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialWeightFilter,
} from './appSupport'
import {
  DialogPortal,
  LibrarySidebar,
  NativeButton,
  NativeMenu,
  NativeSearchField,
  NativeSelectField,
  NativeTextField,
  type NativeSelectOption
} from '../ui/native'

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
  { value: 'updated_desc', label: '最近更新' },
  { value: 'created_desc', label: '最近添加' },
  { value: 'weight_desc', label: '权重高到低' },
  { value: 'weight_asc', label: '权重低到高' },
  { value: 'type_asc', label: '按类型' },
]

export type MaterialGroupPanelProps = {
  navigation?: ReactNode
  footer?: ReactNode
}

// 中文注释：是什么：MaterialGroupPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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

// 中文注释：是什么：MaterialLibraryDialog 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function MaterialLibraryDialog({
  busy,
  children,
  description,
  onClose,
  title,
}: MaterialLibraryDialogProps) {
  return (
    <DialogPortal>
      <section
        className="material-library-dialog-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="素材库内容"
        aria-busy={busy}
        data-dialog-busy={busy ? 'true' : undefined}
        onMouseDown={
          /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
  materialSourceFilter: string
  materialSourceOptions: string[]
  materialSortMode: MaterialSortMode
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
  onTagFilterChange: (value: string) => void
  onSourceFilterChange: (value: string) => void
  onSortModeChange: (value: MaterialSortMode) => void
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

// 中文注释：是什么：MaterialToolsPanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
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
  materialSourceFilter,
  materialSourceOptions,
  materialSortMode,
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
  onTagFilterChange,
  onSourceFilterChange,
  onSortModeChange,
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
  const tagFilterOptions: NativeSelectOption<string>[] = [
    { value: '', label: '全部标签' },
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ...materialTagOptions.map((tag) => ({ value: tag, label: `#${tag}` })),
  ]
  const sourceFilterOptions: NativeSelectOption<string>[] = [
    { value: '', label: '全部来源' },
    ...materialSourceOptions.map((source) => ({ value: source, label: source })),
  ]

  return (
    <>
      <div className="list-tools">
        <NativeSearchField
          fieldClassName="search-box"
          value={searchTerm}
          onChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            (event) => onSearchTermChange(event.target.value)}
          placeholder="搜索素材"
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
        <NativeButton
          className="native-action-button"
          onClick={onSelectAllFiltered}
          disabled={!filteredItemCount}
        >
          <Check size={17} />
          <span>全选</span>
        </NativeButton>
        <NativeButton
          className="native-action-button"
          onClick={onCopyGroup}
          disabled={!selectedGroupId || !statusOk || busy}
        >
          <Copy size={17} />
          <span>复制库</span>
        </NativeButton>
        <NativeMenu
          value={mergeTargetGroupId ?? ''}
          onChange={
            /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
          onClick={onMergeGroup}
          disabled={!selectedGroupId || mergeTargetGroupId === null || busy}
        >
          <GitMerge size={17} />
          <span>合并</span>
        </NativeButton>
        <NativeButton
          className="native-action-button danger-text"
          onClick={onArchiveGroup}
          disabled={!selectedGroupId || !statusOk || busy}
        >
          <Archive size={17} />
          <span>归档</span>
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
            <NativeButton className="native-action-button" onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => void onBatchUpdateItems(true)} disabled={busy}>
              <Check size={17} />
              <span>启用</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              () => void onBatchUpdateItems(false)} disabled={busy}>
              <X size={17} />
              <span>停用</span>
            </NativeButton>
            <NativeMenu
              value={moveTargetGroupId ?? ''}
              onChange={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (event) => onMoveTargetGroupChange(Number(event.target.value) || null)}
            >
              <option value="">移动到</option>
              {groups
                .filter(
                  /* 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (group) => group.id !== selectedGroupId)
                .map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (group) => (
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
              value={moveNewGroupName}
              onChange={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (event) => onMoveNewGroupNameChange(event.target.value)}
              placeholder="新素材库名"
              title="把已选素材移动到新素材库"
            />
            <NativeButton
              className="native-action-button"
              onClick={onMoveSelectedItemsToNewGroup}
              disabled={!moveNewGroupName.trim() || busy}
            >
              <FolderPlus size={17} />
              <span>移到新库</span>
            </NativeButton>
            <NativeTextField
              className="native-inline-input tag-input"
              value={batchTagValue}
              onChange={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (event) => onBatchTagValueChange(event.target.value)}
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
            <NativeTextField
              className="native-inline-input tag-input"
              value={batchReplaceFind}
              onChange={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (event) => onBatchReplaceFindChange(event.target.value)}
              placeholder="查找"
              title="批量查找文本"
            />
            <NativeTextField
              className="native-inline-input tag-input"
              value={batchReplaceValue}
              onChange={
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
                /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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
