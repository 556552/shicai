import { ArrowDown, ArrowUp, LayoutGrid, List } from 'lucide-react'
import { NativeButton, NativeMenu, NativeSegmentedControl } from '../ui/native'
import { formatFileSize, type MaterialGroup } from './appSupport'
import {
  MATERIAL_LIBRARY_SORT_OPTIONS,
  normalizeMaterialLibraryViewPreference,
  type MaterialLibrarySort,
  type MaterialLibraryViewPreference,
} from './materialLibraryView'

type ViewControlsProps = {
  preference: MaterialLibraryViewPreference
  onChange: (preference: MaterialLibraryViewPreference) => void
  manualReorderEnabled?: boolean
}

const sizeDescription = '有效素材正文、附件和库内文件资源的总大小；同库文件去重，不含缩略图及历史修订'

export function MaterialLibraryViewControls({ preference, onChange, manualReorderEnabled = true }: ViewControlsProps) {
  return (
    <div className="material-library-view-toolbar" role="group" aria-label="素材库显示与排序">
      <NativeSegmentedControl
        label="素材库显示方式"
        value={preference.view}
        onChange={(view) => onChange({ ...preference, view })}
        options={[
          { value: 'grid', label: <><LayoutGrid size={15} aria-hidden="true" />卡片</> },
          { value: 'list', label: <><List size={15} aria-hidden="true" />列表</> },
        ]}
      />
      <NativeMenu aria-label="素材库排序" value={preference.sort} onChange={(event) => onChange(normalizeMaterialLibraryViewPreference({ ...preference, sort: event.target.value }))}>
        {MATERIAL_LIBRARY_SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{!manualReorderEnabled && option.value === 'manual' ? '默认顺序' : option.label}</option>)}
      </NativeMenu>
      <small className="material-library-sort-note">置顶优先{manualReorderEnabled ? ` · ${preference.sort === 'manual' ? '可拖动调整顺序' : '切回默认顺序可拖动'}` : ''}</small>
    </div>
  )
}

export function MaterialLibraryListHeading({ preference, onChange }: ViewControlsProps) {
  function column(label: string, initial: Exclude<MaterialLibrarySort, 'manual'>) {
    const field = initial.split('-')[0]
    const active = preference.sort.startsWith(`${field}-`)
    const descending = preference.sort.endsWith('-desc')
    const next = active ? `${field}-${descending ? 'asc' : 'desc'}` as MaterialLibrarySort : initial
    return (
      <NativeButton className="native-action-button compact quiet material-library-column-sort" aria-label={`按${label}排序`} aria-pressed={active} title={label === '大小' ? sizeDescription : `按${label}排序`} onClick={() => onChange({ ...preference, sort: next })}>
        {label}{active ? descending ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" /> : null}
      </NativeButton>
    )
  }
  return (
    <div className="material-library-list-heading" role="group" aria-label="列表列标题">
      <span>{column('名称', 'name-asc')}</span>
      <div className="material-library-row-metadata">
        <span>{column('创建时间', 'created-asc')}</span>
        <span>{column('最近更新', 'updated-desc')}</span>
        <span>{column('大小', 'size-desc')}</span>
      </div>
      <span>操作</span>
    </div>
  )
}

export function MaterialLibraryRowMetadata({ group }: { group: MaterialGroup }) {
  const updatedAt = group.lastUpdatedAt ?? group.updatedAt
  return (
    <div className="material-library-row-metadata" aria-label={`${group.name} 时间与大小`}>
      <span data-label="创建时间" title={`创建时间：${group.createdAt || '未知'}`}>{group.createdAt?.slice(0, 16).replace('T', ' ') || '—'}</span>
      <span data-label="最近更新" title={`最近更新：${updatedAt || '未知'}`}>{updatedAt?.slice(0, 16).replace('T', ' ') || '—'}</span>
      <span data-label="大小" title={sizeDescription}>{typeof group.sizeBytes === 'number' && Number.isFinite(group.sizeBytes) && group.sizeBytes >= 0 ? formatFileSize(group.sizeBytes) : '—'}</span>
    </div>
  )
}