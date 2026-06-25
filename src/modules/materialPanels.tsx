import { Check, Layers, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import type {
  MaterialGroup,
  MaterialSortMode,
  MaterialStatusFilter,
  MaterialTypeFilter,
  MaterialWeightFilter,
} from './appSupport'
import { AmbientArtwork } from './AmbientArtwork'
import { buildGroupAmbientVisual } from './visualIdentity'
import { LibrarySidebar } from '../ui/native'

export type MaterialGroupPanelProps = {
  groups: MaterialGroup[]
  selectedGroupId: number | null
  newGroupName: string
  renamingGroupId: number | null
  renameValue: string
  statusOk: boolean
  busy: boolean
  onNewGroupNameChange: (value: string) => void
  onCreateGroup: () => void | Promise<void>
  onSelectGroup: (groupId: number) => void | Promise<void>
  onStartRename: (group: MaterialGroup) => void
  onRenameValueChange: (value: string) => void
  onRenameGroup: () => void | Promise<void>
  onCancelRename: () => void
  onRequestDeleteGroup: (group: MaterialGroup) => void
}

export function MaterialGroupPanel({
  groups,
  selectedGroupId,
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
  return (
    <LibrarySidebar className="panel group-panel" aria-label="素材库">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">素材库</span>
          <strong>{groups.length}</strong>
        </div>
        <Layers size={18} />
      </div>

      <div className="group-create">
        <input
          value={newGroupName}
          onChange={(event) => onNewGroupNameChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void onCreateGroup()
          }}
          placeholder="新素材库"
          disabled={!statusOk || busy}
        />
        <button className="icon-button primary" title="新增素材库" onClick={onCreateGroup}>
          <Plus size={18} />
        </button>
      </div>

      <div className="group-list">
        {groups.map((group) => {
          const active = group.id === selectedGroupId
          const visual = buildGroupAmbientVisual(group)

          return (
            <div
              className={active ? 'group-row ambient-group-row active' : 'group-row ambient-group-row'}
              key={group.id}
            >
              <AmbientArtwork visual={visual} variant="tile" showMeta={false} active={active} />
              {renamingGroupId === group.id ? (
                <input
                  className="inline-input"
                  value={renameValue}
                  onChange={(event) => onRenameValueChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void onRenameGroup()
                    if (event.key === 'Escape') onCancelRename()
                  }}
                  autoFocus
                />
              ) : (
                <button
                  className="group-main"
                  onClick={() => void onSelectGroup(group.id)}
                  disabled={busy}
                >
                  <span>{group.name}</span>
                  <small>{group.itemCount}</small>
                </button>
              )}

              <div className="row-actions">
                {renamingGroupId === group.id ? (
                  <>
                    <button className="icon-button compact" title="保存" onClick={onRenameGroup}>
                      <Check size={15} />
                    </button>
                    <button
                      className="icon-button compact"
                      title="取消"
                      onClick={onCancelRename}
                    >
                      <X size={15} />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      className="icon-button compact"
                      title="重命名"
                      onClick={() => onStartRename(group)}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      className="icon-button compact danger"
                      title="删除"
                      disabled={busy}
                      onClick={() => onRequestDeleteGroup(group)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </LibrarySidebar>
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
  return (
    <>
      <div className="list-tools">
        <label className="search-box">
          <Search size={17} />
          <input
            value={searchTerm}
            onChange={(event) => onSearchTermChange(event.target.value)}
            placeholder="搜索素材"
          />
        </label>
        <select
          className="filter-select"
          value={materialStatusFilter}
          onChange={(event) => onStatusFilterChange(event.target.value as MaterialStatusFilter)}
          title="启用状态"
        >
          <option value="all">全部状态</option>
          <option value="enabled">仅启用</option>
          <option value="disabled">仅停用</option>
        </select>
        <select
          className="filter-select"
          value={materialTypeFilter}
          onChange={(event) => onTypeFilterChange(event.target.value as MaterialTypeFilter)}
          title="素材类型"
        >
          <option value="all">全部类型</option>
          <option value="text">文本</option>
          <option value="multiline">多行文本</option>
          <option value="image">单图</option>
          <option value="gallery">多图</option>
          <option value="mixed">图文</option>
        </select>
        <select
          className="filter-select"
          value={materialWeightFilter}
          onChange={(event) => onWeightFilterChange(event.target.value as MaterialWeightFilter)}
          title="权重筛选"
        >
          <option value="all">全部权重</option>
          <option value="zero">权重 0</option>
          <option value="positive">权重大于 0</option>
          <option value="heavy">权重 ≥ 2</option>
        </select>
        <select
          className="filter-select"
          value={materialTagFilter}
          onChange={(event) => onTagFilterChange(event.target.value)}
          title="标签筛选"
        >
          <option value="">全部标签</option>
          {materialTagOptions.map((tag) => (
            <option value={tag} key={tag}>
              #{tag}
            </option>
          ))}
        </select>
        <select
          className="filter-select"
          value={materialSortMode}
          onChange={(event) => onSortModeChange(event.target.value as MaterialSortMode)}
          title="排序"
        >
          <option value="updated_desc">最近更新</option>
          <option value="created_desc">最近添加</option>
          <option value="weight_desc">权重高到低</option>
          <option value="weight_asc">权重低到高</option>
          <option value="type_asc">按类型</option>
        </select>
        <button
          className="text-button"
          onClick={onSelectAllFiltered}
          disabled={!filteredItemCount}
        >
          <Check size={17} />
          <span>全选</span>
        </button>
        <button
          className="icon-button danger"
          title={selectedCount ? `删除已选 ${selectedCount} 条素材` : '清空当前素材库'}
          onClick={onRequestClearGroupItems}
          disabled={!statusOk || busy || currentItemCount === 0}
        >
          <Trash2 size={18} />
        </button>
      </div>

      {selectedCount ? (
        <div className="batch-tools">
          <strong>已选 {selectedCount} 条</strong>
          <div className="button-row">
            <button className="text-button" onClick={() => void onBatchUpdateItems(true)} disabled={busy}>
              <Check size={17} />
              <span>启用</span>
            </button>
            <button className="text-button" onClick={() => void onBatchUpdateItems(false)} disabled={busy}>
              <X size={17} />
              <span>停用</span>
            </button>
            <select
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
            </select>
            <button
              className="text-button"
              onClick={onMoveSelectedItems}
              disabled={moveTargetGroupId === null || busy}
            >
              <Layers size={17} />
              <span>移动</span>
            </button>
            <input
              className="inline-input tag-input"
              value={batchTagValue}
              onChange={(event) => onBatchTagValueChange(event.target.value)}
              placeholder="标签"
              title="给已选文本素材批量打标签"
            />
            <button
              className="text-button"
              onClick={onTagSelectedItems}
              disabled={!batchTagValue.trim() || busy}
            >
              <Plus size={17} />
              <span>打标签</span>
            </button>
            <button
              className="text-button danger-text"
              onClick={onRequestBatchDeleteItems}
              disabled={busy}
            >
              <Trash2 size={17} />
              <span>删除</span>
            </button>
            <button className="icon-button" title="取消选择" onClick={onClearSelectedItems}>
              <X size={17} />
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
