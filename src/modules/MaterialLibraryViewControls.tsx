import { ArrowDown, ArrowUp, LayoutGrid, List } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { BufferedSearchField, NativeButton, NativeMenu, NativeSegmentedControl } from '../ui/native'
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

type CatalogSearch = { value: string; onChange: (value: string) => void; resultCount: number; disabled?: boolean }
type CatalogSelection = { search: ReactNode; resultCount: number }

const sizeDescription = '有效素材正文、附件和库内文件资源的总大小；同库文件去重，不含缩略图及历史修订'
const viewOptionLabelStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 'var(--apple-space-1)', paddingInline: 'var(--apple-space-2)' }

export function MaterialLibraryCatalogScope({ label, path, children }: { label: string; path: string; children?: ReactNode }) {
  return <div className="material-category-scope-bar">
    <span><small>{label}</small><strong title={path}>{path}</strong></span>
    {children}
  </div>
}

export function MaterialLibraryViewControls({ preference, onChange, manualReorderEnabled = true, search, selection }: ViewControlsProps & {
  search?: CatalogSearch
  selection?: CatalogSelection
}) {
  // 组合输入结束后及时更新卡片，避免失焦时重排用户正在点击的目标。
  const searchField = selection ? selection.search : search && (
    <BufferedSearchField aria-label="查找素材库" placeholder="按名称或说明查找素材库" value={search.value} onValueChange={search.onChange} disabled={search.disabled} commitDelayMs={0} />
  )
  const resultCount = selection?.resultCount ?? search?.resultCount
  const reorderEnabled = manualReorderEnabled && !selection
  return (
    <div className="material-library-view-toolbar" role="group" aria-label="素材库显示与排序">
      {searchField ? <div style={{ flex: '1 1 14rem', minWidth: 0 }}>{searchField}</div> : null}
      <div className="material-library-view-toolbar" style={{ maxWidth: '100%' }}>
        <NativeSegmentedControl
          label="素材库显示方式"
          value={preference.view}
          onChange={(view) => onChange({ ...preference, view })}
          options={[
            { value: 'grid', label: <span style={viewOptionLabelStyle}><LayoutGrid size={15} aria-hidden="true" />卡片</span> },
            { value: 'list', label: <span style={viewOptionLabelStyle}><List size={15} aria-hidden="true" />列表</span> },
          ]}
        />
        <NativeMenu aria-label="素材库排序" value={preference.sort} onChange={(event) => onChange(normalizeMaterialLibraryViewPreference({ ...preference, sort: event.target.value }))}>
          {MATERIAL_LIBRARY_SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{!reorderEnabled && option.value === 'manual' ? '默认顺序' : option.label}</option>)}
        </NativeMenu>
      </div>
      <small className="material-library-sort-note">
        {resultCount === undefined ? null : (
          <><span aria-live="polite">{!selection && search?.value.trim() ? '找到 ' : ''}{resultCount} 个素材库</span> · </>
        )}
        置顶优先{!reorderEnabled ? '' : ` · ${preference.sort === 'manual' ? '可拖动调整顺序' : '切回默认顺序可拖动'}`}
      </small>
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