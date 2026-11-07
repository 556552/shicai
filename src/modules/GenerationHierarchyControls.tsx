import { useMemo, useState, type CSSProperties } from 'react'
import { BufferedSearchField, NativeButton, NativeCheckbox, NativeSegmentedControl, NativeTextField } from '../ui/native'
import type { MaterialHierarchyNode } from './materialHierarchyTypes'
import { materialHierarchyNodeAvailable, resolveMaterialHierarchySelection } from '../../shared/materialHierarchy.mjs'
import type { GenerationHierarchyOptions } from './generationHierarchyStage'

type Props = {
  noun: '大类' | '素材库' | '模块素材库'
  candidates: MaterialHierarchyNode[]
  options: GenerationHierarchyOptions
  disabled: boolean
  pageSize: number
  onChange: (options: GenerationHierarchyOptions) => void
}

const ruleSectionStyle: CSSProperties = { padding: 'var(--apple-space-2)', borderRadius: 'var(--apple-radius-control)', background: 'var(--apple-surface-secondary)' }
const ruleSummaryStyle: CSSProperties = { cursor: 'pointer', fontWeight: 'var(--apple-weight-medium)' }

/** 根库与每个父库复用同一组候选配置；搜索只影响可见列表。 */
export function GenerationHierarchyControls({ noun, candidates, options, disabled, pageSize, onChange }: Props) {
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(options.seed))
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const target = noun === '大类' ? 'category' : noun === '素材库' ? 'library' : 'module'
  const selection = resolveMaterialHierarchySelection(candidates, options.selectedIds, target)
  const available = resolveMaterialHierarchySelection(candidates, null, target).nodes
  const selectedIds = new Set(selection.nodes.map((group) => group.id))
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return query ? candidates.filter((group) => group.name.toLocaleLowerCase().includes(query)) : candidates
  }, [candidates, search])
  const update = (patch: Partial<GenerationHierarchyOptions>) => onChange({ ...options, ...patch })
  function toggle(id: number) {
    const ids = new Set(options.selectedIds ?? available.map((group) => group.id))
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    update({ selectedIds: [...ids] })
  }
  return <div className="dialog-form-fields generation-hierarchy-controls">
    <details style={ruleSectionStyle} open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
      <summary style={ruleSummaryStyle}>高级随机设置</summary>
      <div className="dialog-form-fields">
        <label className="dialog-form-fields native-select-field">固定种子<NativeTextField aria-label={`${noun}固定种子`} value={options.seed} maxLength={200} disabled={disabled} onChange={(event) => update({ seed: event.target.value })} placeholder="可选" /></label>
        <small>留空时每次重新随机；相同种子在候选与规则不变时可复现结果。</small>
      </div>
    </details>
    <details style={ruleSectionStyle}>
      <summary style={ruleSummaryStyle}>{noun}候选范围：{options.selectedIds === null ? '全部可用' : `指定 ${selection.nodes.length} 个`}</summary>
      <div className="dialog-form-fields">
        <NativeSegmentedControl label={`${noun}候选范围`} value={options.selectedIds === null ? 'all' : 'selected'} onChange={(value) => update({ selectedIds: value === 'all' ? null : available.map((group) => group.id) })} options={[{ value: 'all', label: '全部可用', disabled }, { value: 'selected', label: '指定候选', disabled }]} />
        <small>搜索只筛选列表，已选候选会保留。</small>
        <div className="button-row material-library-view-toolbar">
          <BufferedSearchField aria-label={`查找${noun}候选`} value={search} disabled={disabled} onValueChange={(value) => { setSearch(value); setVisibleCount(pageSize) }} placeholder={`查找${noun}`} />
          {options.selectedIds !== null ? <NativeButton disabled={disabled} onClick={() => update({ selectedIds: available.map((group) => group.id) })}>全选可用候选</NativeButton> : null}
          <NativeButton disabled={disabled || options.selectedIds === null || !options.selectedIds.length} onClick={() => update({ selectedIds: [] })}>清空候选选择</NativeButton>
          {selection.unavailableIds.length ? <><span role="status">{selection.unavailableIds.length} 个已选候选已失效</span><NativeButton disabled={disabled} onClick={() => update({ selectedIds: selection.nodes.map((group) => group.id) })}>移除失效候选</NativeButton></> : null}
        </div>
        <div className="generation-hierarchy-candidate-list material-library-card-copy" aria-label={`${noun}可选候选`}>
          {filtered.slice(0, visibleCount).map((group) => <NativeCheckbox key={group.id} checked={selectedIds.has(group.id)} disabled={disabled || !materialHierarchyNodeAvailable(group, target)} onChange={() => toggle(group.id)} label={group.name} />)}
          {!filtered.length ? <p>{search ? `没有匹配的${noun}，可清空搜索查看全部。` : `当前没有${noun}，可前往素材库创建。`}</p> : null}
        </div>
        {filtered.length > visibleCount ? <NativeButton disabled={disabled} onClick={() => setVisibleCount((count) => count + pageSize)}>继续显示候选</NativeButton> : null}
      </div>
    </details>
    <small role="status">{options.selectedIds === null ? `全部 ${available.length} 个可用${noun}参与抽取` : `已选 ${selection.nodes.length} / ${available.length} 个可用${noun}参与抽取`}</small>
  </div>
}