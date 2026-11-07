import { Check, Folder } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MAX_ARRAY_LENGTH } from '../../shared/commandSchemaUtils.mjs'
import { isMaterialGroupUsable, materialHierarchyAvailable } from '../../shared/materialHierarchy.mjs'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { BufferedSearchField, CategoryOutline, NativeButton, NativeCheckbox, NativeSegmentedControl } from '../ui/native'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import { MaterialLibraryCardButton } from './MaterialLibraryCard'
import { MATERIAL_LIBRARY_PAGE_SIZE } from './appStateHelpers'

import { type GenerationNodeSelection, generationNodeLevelLabels as labels } from './generationNodeSelection'

/** 只选择当前层的节点。分类树、搜索与续显均只改变浏览位置，不能替换已选范围。 */
export function GenerationNodeSourceBrowser({ groups, categories, source, onChange, onAdvanced }: {
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  source: GenerationNodeSelection
  onChange: (source: GenerationNodeSelection) => void
  onAdvanced: () => void
}) {
  const level = source.kind === 'categories' ? 'category' : source.target
  const ids = source.kind === 'categories' ? source.categoryIds : source.groupIds
  const selected = useMemo(() => new Set(ids), [ids])
  const [multiple, setMultiple] = useState(ids.length > 1)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<number | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set(categories.map((category) => category.id)))
  const [visible, setVisible] = useState(MATERIAL_LIBRARY_PAGE_SIZE * 2)
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories), [categories])
  const byId = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])
  const descendants = useMemo(() => filter === null ? null : categoryIndex.descendantIds(filter), [categoryIndex, filter])
  const candidates = useMemo(() => level === 'category' ? categories : groups.filter((group) => isMaterialGroupUsable(group, byId)
    && (level === 'library' ? group.parentGroupId == null : group.parentGroupId != null && materialHierarchyAvailable(group))), [level, categories, groups, byId])
  const filtered = useMemo(() => {
    const text = query.trim().toLocaleLowerCase()
    return candidates.filter((entry) => {
      const categoryId = level === 'category' ? entry.id : (entry as MaterialGroup).categoryId
      if (descendants && (categoryId == null || !descendants.has(categoryId))) return false
      return !text || `${entry.name} ${level === 'category' ? '' : byId.get((entry as MaterialGroup).parentGroupId ?? 0)?.name ?? ''} ${categoryId == null ? '未分类' : categoryIndex.path(categoryId)}`.toLocaleLowerCase().includes(text)
    })
  }, [candidates, query, descendants, level, categoryIndex, byId])
  const changeIds = (next: number[]) => onChange(level === 'category' ? { kind: 'categories', categoryIds: next } : { kind: 'selection', target: level, groupIds: next })
  const toggle = (id: number) => {
    if (!multiple) { changeIds([id]); return }
    const next = new Set(ids)
    if (next.has(id)) next.delete(id)
    else if (next.size < MAX_ARRAY_LENGTH) next.add(id)
    changeIds([...next])
  }
  return <>
    <NativeSegmentedControl label="生成层级" value={level} onChange={(value) => {
      onChange(value === 'category' ? { kind: 'categories', categoryIds: [] } : { kind: 'selection', target: value, groupIds: [] })
      setVisible(MATERIAL_LIBRARY_PAGE_SIZE * 2)
    }} options={[{ value: 'category', label: '大类' }, { value: 'library', label: '大素材库' }, { value: 'module', label: '小素材库' }]} />
    <div className="generator-source-tools">
      <NativeCheckbox label="多选范围" checked={multiple} onChange={(event) => { setMultiple(event.target.checked); if (!event.target.checked && ids.length > 1) changeIds([]) }} />
      <NativeButton className="native-action-button compact" disabled={!ids.length} onClick={() => changeIds([])}>清空已选范围</NativeButton>
      <NativeButton className="native-action-button compact" onClick={onAdvanced}>分类与自定义范围</NativeButton>
      <small>先随机生成{labels[level]}，点击结果继续下一层。</small>
    </div>
    <div className="generator-source-browser material-library-browser">
      <aside className="material-category-sidebar" aria-label="素材库大类">
        <div className="material-category-heading"><strong>分类目录</strong><small>{categories.length}</small></div>
        <div className="material-category-list">
          <NativeButton className="material-category-button" aria-current={filter === null ? 'page' : undefined} onClick={() => { setFilter(null); setVisible(MATERIAL_LIBRARY_PAGE_SIZE * 2) }}>全部分类</NativeButton>
          <CategoryOutline treeOnly ariaLabel="生成范围分类" selectedKey={filter === null ? null : `category:${filter}`} nodes={categoryIndex.visibleRows(new Set(categories.map((category) => category.id))).map(({ category, depth, hasChildren }) => ({
            key: `category:${category.id}`, parentKey: category.parentId === null ? null : `category:${category.parentId}`, depth, hasChildren,
            expanded: expanded.has(category.id), label: category.name, path: categoryIndex.path(category.id),
          }))} onSelect={(key) => { setFilter(Number(key.slice('category:'.length))); setVisible(MATERIAL_LIBRARY_PAGE_SIZE * 2) }} onToggle={(key) => {
            const id = Number(key.slice('category:'.length)); setExpanded((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
          }} />
        </div>
      </aside>
      <div className="material-library-catalog">
        <BufferedSearchField aria-label="查找生成范围" data-dialog-autofocus value={query} onValueChange={(value) => { setQuery(value); setVisible(MATERIAL_LIBRARY_PAGE_SIZE * 2) }} placeholder={`查找${labels[level]}`} commitDelayMs={0} />
        <small>已选 {ids.length} 个{labels[level]} · 搜索与分类筛选保留选择{ids.length >= MAX_ARRAY_LENGTH ? ` · 最多选择 ${MAX_ARRAY_LENGTH} 个` : ''}</small>
        <div className="material-library-grid generator-source-groups" data-view="grid" role={multiple ? 'group' : 'radiogroup'} aria-label="可选生成范围">
          {filtered.slice(0, visible).map((entry) => <article key={entry.id} className={selected.has(entry.id) ? 'material-library-card selected' : 'material-library-card'}>
            {level === 'category' ? <NativeButton className="material-library-card-main generator-source-group" role={multiple ? 'checkbox' : 'radio'} aria-checked={selected.has(entry.id)} onClick={() => toggle(entry.id)}>
              <Folder size={24} /><span className="material-library-card-copy"><strong>{entry.name}</strong><small>{categoryIndex.path(entry.id)}</small></span>{selected.has(entry.id) ? <Check size={17} /> : null}
            </NativeButton> : <MaterialLibraryCardButton className="generator-source-group" group={entry as MaterialGroup} locationLabel={`${categoryIndex.path((entry as MaterialGroup).categoryId)}${byId.get((entry as MaterialGroup).parentGroupId ?? 0)?.name ? ` › ${byId.get((entry as MaterialGroup).parentGroupId ?? 0)?.name}` : ''}`} role={multiple ? 'checkbox' : 'radio'} aria-checked={selected.has(entry.id)} trailing={selected.has(entry.id) ? <Check size={17} /> : undefined} onClick={() => toggle(entry.id)} />}
          </article>)}
          {!filtered.length ? <div className="generator-source-empty">没有匹配的{labels[level]}，请切换分类或清除搜索。</div> : null}
        </div>
        {filtered.length > visible ? <NativeButton className="load-more-button" onClick={() => setVisible((value) => value + MATERIAL_LIBRARY_PAGE_SIZE)}>继续显示候选</NativeButton> : null}
      </div>
    </div>
  </>
}