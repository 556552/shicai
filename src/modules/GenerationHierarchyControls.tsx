import { useMemo, useState } from 'react'
import { BufferedSearchField, NativeButton, NativeCheckbox, NativeSegmentedControl, NativeTextField } from '../ui/native'
import { MAX_GENERATION_COUNT, type MaterialGroup } from './appSupport'
import { materialHierarchyAvailable, resolveMaterialHierarchySelection } from './materialHierarchy'
import type { GenerationHierarchyOptions } from './generationHierarchyStage'

type Props = {
  noun: '素材库' | '模块素材库'
  candidates: MaterialGroup[]
  options: GenerationHierarchyOptions
  disabled: boolean
  pageSize: number
  onChange: (options: GenerationHierarchyOptions) => void
}

/** 根库与每个父库复用同一组候选配置；搜索只影响可见列表。 */
export function GenerationHierarchyControls({ noun, candidates, options, disabled, pageSize, onChange }: Props) {
  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const selection = resolveMaterialHierarchySelection(candidates, options.selectedIds)
  const available = resolveMaterialHierarchySelection(candidates).nodes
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
    <div className="button-row material-library-view-toolbar">
      <label className="dialog-form-fields native-select-field">抽取{noun}数量<NativeTextField aria-label={`抽取${noun}数量`} type="number" min={1} max={MAX_GENERATION_COUNT} step={1} value={options.count} disabled={disabled} onChange={(event) => update({ count: event.target.value })} /></label>
      <label className="dialog-form-fields native-select-field">固定种子<NativeTextField aria-label={`${noun}固定种子`} value={options.seed} maxLength={200} disabled={disabled} onChange={(event) => update({ seed: event.target.value })} placeholder="可选" /></label>
      <NativeCheckbox label="允许重复" checked={options.allowRepeat} disabled={disabled} onChange={(event) => update({ allowRepeat: event.target.checked })} />
    </div>
    <details>
      <summary>{noun}候选范围：{options.selectedIds === null ? '全部可用' : `指定 ${selection.nodes.length} 个`}</summary>
      <div className="dialog-form-fields">
        <NativeSegmentedControl label={`${noun}候选范围`} value={options.selectedIds === null ? 'all' : 'selected'} onChange={(value) => update({ selectedIds: value === 'all' ? null : available.map((group) => group.id) })} options={[{ value: 'all', label: '全部可用', disabled }, { value: 'selected', label: '指定候选', disabled }]} />
        <div className="button-row material-library-view-toolbar">
          <BufferedSearchField aria-label={`查找${noun}候选`} value={search} disabled={disabled} onValueChange={(value) => { setSearch(value); setVisibleCount(pageSize) }} placeholder={`查找${noun}`} />
          <NativeButton disabled={disabled || options.selectedIds === null || !options.selectedIds.length} onClick={() => update({ selectedIds: [] })}>清空候选选择</NativeButton>
          {selection.unavailableIds.length ? <><span role="status">{selection.unavailableIds.length} 个已选候选已失效</span><NativeButton disabled={disabled} onClick={() => update({ selectedIds: selection.nodes.map((group) => group.id) })}>移除失效候选</NativeButton></> : null}
        </div>
        <div className="generation-hierarchy-candidate-list material-library-card-copy" aria-label={`${noun}可选候选`}>
          {filtered.slice(0, visibleCount).map((group) => <NativeCheckbox key={group.id} checked={selectedIds.has(group.id)} disabled={disabled || !materialHierarchyAvailable(group)} onChange={() => toggle(group.id)} label={group.name} />)}
          {!filtered.length ? <p>当前没有匹配的{noun}。</p> : null}
        </div>
        {filtered.length > visibleCount ? <NativeButton disabled={disabled} onClick={() => setVisibleCount((count) => count + pageSize)}>继续显示候选</NativeButton> : null}
      </div>
    </details>
    <small>当前 {selection.nodes.length} 个可用候选；每层按同级候选等概率抽取。</small>
  </div>
}