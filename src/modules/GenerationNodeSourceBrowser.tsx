import type { GenerationSourceScope } from './generationSource'
import { Folder, Layers, Pin } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { MAX_ARRAY_LENGTH } from '../../shared/commandSchemaUtils.mjs'
import { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, isMaterialGroupUsable, materialHierarchyAvailable } from '../../shared/materialHierarchy.mjs'
import { createMaterialCategoryIndex } from '../materialLibraryCategories'
import { BufferedSearchField, CategoryOutline, NativeButton } from '../ui/native'
import type { MaterialCategory, MaterialGroup } from './appSupport'
import { MaterialLibraryCardButton } from './MaterialLibraryCard'
import { MATERIAL_LIBRARY_PAGE_SIZE } from './appStateHelpers'
import { materialGroupHierarchyRows } from './materialGroupOrdering'
import { materialLibraryOutlineIndex, materialLibraryOutlineNodes } from './materialLibraryOutline'
import { type GenerationNodeSelection, generationNodeLevelLabels as labels, toggleGenerationNodeSelection } from './generationNodeSelection'

/** 目录和卡片直接选择真实节点；展开、搜索与续显只改变浏览位置。 */
export function GenerationNodeSourceBrowser({ groups, categories, pinnedCategoryIds, pinnedGroupIds, source, onChange, onAdvanced, onContentSource }: {
  groups: MaterialGroup[]
  categories: MaterialCategory[]
  pinnedCategoryIds: ReadonlySet<number>
  pinnedGroupIds: ReadonlySet<number>
  source: GenerationNodeSelection
  onChange: (source: GenerationNodeSelection) => void
  onAdvanced: () => void
  onContentSource?: (scope: Extract<GenerationSourceScope, { kind: 'group' }>) => void
}) {
  const level = source.kind === 'categories' ? 'category' : source.target
  const ids = source.kind === 'categories' ? source.categoryIds : source.groupIds
  const selectedKeys = useMemo(() => new Set(ids.map((id) => `${level === 'category' ? 'category' : 'library'}:${id}`)), [ids, level])
  const [query, setQuery] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const [initialSelectedId] = useState(ids.length === 1 && level !== 'category' ? ids[0] : null)
  const [browseKey, setBrowseKey] = useState('all')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => {
    const index = createMaterialGroupIndex(groups)
    const modules = new Set(source.kind === 'selection' && source.target === 'module' ? source.groupIds : [])
    return new Set(['unclassified', ...categories.map((category) => `category:${category.id}`),
      ...groups.filter((group) => modules.has(group.id)).flatMap((group) => index.ancestorIds(group.id).map((id) => `library:${id}`))])
  })
  const [visible, setVisible] = useState(MATERIAL_LIBRARY_PAGE_SIZE * 2)
  const categoryIndex = useMemo(() => createMaterialCategoryIndex(categories, pinnedCategoryIds), [categories, pinnedCategoryIds])
  const outline = useMemo(() => materialLibraryOutlineIndex(groups, [], []), [groups])
  const byId = outline.groupById
  const tree = useMemo(() => createMaterialGroupIndex(groups), [groups])
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])
  const selectedEntries = useMemo(() => !reviewing ? [] : ids.map((id) => {
    const entry = level === 'category' ? categoryById.get(id) : byId.get(id)
    const group = level === 'category' ? undefined : byId.get(id)
    return { id, name: entry?.name ?? '来源已失效', path: entry ? level === 'category' ? categoryIndex.path(id)
      : [categoryIndex.path(group?.categoryId), ...(group ? tree.ancestorIds(group.id).map((id) => byId.get(id)?.name) : [])].filter(Boolean).join(' › ') : `编号 ${id}` }
  }), [reviewing, ids, level, byId, categoryById, categoryIndex, tree])
  const browsedGroup = browseKey.startsWith('library:') ? byId.get(Number(browseKey.slice('library:'.length))) : undefined
  const descendants = useMemo(() => browseKey.startsWith('category:') ? categoryIndex.descendantIds(Number(browseKey.slice('category:'.length))) : null, [categoryIndex, browseKey])
  const candidates = useMemo(() => groups.filter((group) => tree.isUsable(group.id)), [groups, tree])
  // 仅同名来源补充分类；常规卡片保留名称和一行简要数量。
  const repeatedNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const group of candidates) counts.set(group.name, (counts.get(group.name) ?? 0) + 1)
    return new Set([...counts].filter(([, count]) => count > 1).map(([name]) => name))
  }, [candidates])
  const filtered = useMemo(() => {
    const text = query.trim().toLocaleLowerCase()
    return materialGroupHierarchyRows(candidates.filter((group) => {
      // 搜索完整目录，跨分类继续勾选时保留当前范围。
      if (!text) {
        if (browsedGroup && group.id !== browsedGroup.id && group.parentGroupId !== browsedGroup.id) return false
        if (browseKey === 'unclassified' && group.categoryId != null) return false
        if (descendants && (group.categoryId == null || !descendants.has(group.categoryId))) return false
      }
      return !text || `${group.name} ${group.description ?? ''} ${tree.ancestorIds(group.id).map((id) => byId.get(id)?.name).join(' ')} ${categoryIndex.path(group.categoryId)}`.toLocaleLowerCase().includes(text)
    }))
  }, [candidates, query, browseKey, browsedGroup, descendants, categoryIndex, byId, tree])
  // 只分开展示层级，不改变已选范围；分页仍使用同一个总量，避免重复铺开长列表。
  const sections = useMemo(() => [
    { level: 'library' as const, rows: filtered.filter(({ group }) => group.parentGroupId == null) },
    { level: 'module' as const, rows: filtered.filter(({ group }) => group.parentGroupId != null) },
  ], [filtered])
  const nodes = useMemo(() => materialLibraryOutlineNodes([
    { key: 'unclassified', parentKey: null, depth: 0, label: '未分类', hasChildren: false, expanded: expanded.has('unclassified'), selectable: false },
    ...categoryIndex.visibleRows(new Set(categories.map((category) => category.id))).map(({ category, depth, hasChildren }) => ({
      key: `category:${category.id}`, parentKey: depth === 0 ? null : `category:${category.parentId}`, depth, hasChildren,
      expanded: expanded.has(`category:${category.id}`), label: category.name, path: categoryIndex.path(category.id),
    })),
  ], outline.children, (key) => expanded.has(key)), [categoryIndex, categories, expanded, outline])
  const selectable = (key: string) => {
    if (!key.startsWith('library:')) return true
    const group = byId.get(Number(key.slice('library:'.length)))
    return Boolean(group && (group.parentGroupId == null || materialHierarchyAvailable(group)))
  }
  const browse = (key: string) => { setReviewing(false); setBrowseKey(key); setVisible(MATERIAL_LIBRARY_PAGE_SIZE * 2) }
  const select = (key: string) => {
    if (key.startsWith('category:')) onChange(toggleGenerationNodeSelection(source, 'category', Number(key.slice('category:'.length))))
    else {
      const group = byId.get(Number(key.slice('library:'.length)))
      if (group && selectable(key)) onChange(toggleGenerationNodeSelection(source, group.parentGroupId == null ? 'library' : 'module', group.id))
    }
  }
  return <>
    <div className="generator-source-tools">
      <NativeButton className="native-action-button compact quiet" disabled={!ids.length} onClick={() => onChange(source.kind === 'categories' ? { ...source, categoryIds: [] } : { ...source, groupIds: [] })}>清空已选范围</NativeButton>
      <NativeButton className="native-action-button compact quiet" aria-label="分类与自定义范围" onClick={onAdvanced}>自定义范围</NativeButton>
      <NativeButton className="native-action-button compact quiet" disabled={!ids.length && !reviewing} aria-pressed={reviewing} onClick={() => { setReviewing(!reviewing); setVisible(MATERIAL_LIBRARY_PAGE_SIZE * 2) }}>{reviewing ? '返回目录' : `查看已选 ${ids.length} 项`}</NativeButton>
    </div>
    <div className="generator-source-browser material-library-browser">
      <aside className="material-category-sidebar" aria-label="素材库大类">
        <div className="material-category-heading"><strong>分类目录</strong><small>{categories.length}</small></div>
        <div className="material-category-list">
          <NativeButton className="material-category-button" aria-current={browseKey === 'all' ? 'page' : undefined} onClick={() => browse('all')}>全部分类</NativeButton>
          <CategoryOutline treeOnly ariaLabel="生成范围目录" selectedKey={browseKey === 'all' ? null : browseKey} selectedKeys={selectedKeys} nodes={nodes.map((node) => ({
            ...node, selectable: node.selectable !== false && selectable(node.key),
            // 目录沿用选中高亮和 aria-selected，仅保留置顶信息，不再附加勾选标记。
            meta: (node.key.startsWith('category:') ? pinnedCategoryIds.has(Number(node.key.slice(9))) : node.key.startsWith('library:') && pinnedGroupIds.has(Number(node.key.slice(8)))) ? <Pin size={12} aria-label="已置顶" /> : null,
          }))} onSelect={(key) => { select(key); const group = key.startsWith('library:') ? byId.get(Number(key.slice('library:'.length))) : undefined; browse(group?.parentGroupId != null ? `library:${group.parentGroupId}` : key) }} onToggle={(key) => {
            const next = new Set(expanded)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            browse(key)
            setExpanded(next)
          }} />
        </div>
      </aside>
      {/* 窄屏仍只滚动卡片，避免点击后搜索和已选数量被一起卷走。 */}
      <div className="material-library-catalog" style={{ overflow: 'hidden' }}>
        {!reviewing ? <BufferedSearchField fieldClassName="generator-source-search" aria-label="查找生成范围" data-dialog-autofocus value={query} onValueChange={(value) => { setQuery(value); setVisible(MATERIAL_LIBRARY_PAGE_SIZE * 2) }} placeholder="搜索素材库" commitDelayMs={0} /> : <strong>已选范围 · {labels[level]}</strong>}
        {ids.length >= MAX_ARRAY_LENGTH ? <small role="status">最多选择 {MAX_ARRAY_LENGTH} 个</small> : null}
        {/* 浏览目标改变时回到列表顶部，选择状态仍由上层草稿保存。 */}
        <div key={JSON.stringify([browseKey, query, reviewing])} className="material-library-grid generator-source-groups" data-view="grid" role="group" aria-label={reviewing ? '已选生成范围' : '可选生成范围'} aria-description="同层可多选；选择其他层级会替换当前范围。" style={{ flex: '1 1 auto', overflow: 'auto' }}>
          {reviewing ? selectedEntries.slice(0, visible).map((entry) => <article key={entry.id} className="material-library-card selected">
            <NativeButton className="material-library-card-main generator-source-group" role="checkbox" aria-label={entry.name} aria-checked="true" title={entry.path} onClick={() => onChange(toggleGenerationNodeSelection(source, level, entry.id))}>
              {level === 'category' ? <Folder size={22} /> : <Layers size={22} />}<span className="material-library-card-copy"><strong>{entry.name}</strong><small>{entry.path}</small></span>
            </NativeButton>
          </article>) : sections.map((section, index) => {
            // 两层共用首批上限，同时给小库留出可见名额；打开时补齐首批外的单个已选库。
            const libraryCount = Math.min(sections[0].rows.length, Math.max(Math.ceil(visible / 2), visible - sections[1].rows.length))
            const rows = section.rows.slice(0, index === 0 ? libraryCount : visible - libraryCount)
            const initialRow = section.rows.find(({ group }) => group.id === initialSelectedId)
            if (initialRow && !rows.includes(initialRow)) rows.unshift(initialRow)
            return rows.length ? <Fragment key={section.level}>
              <div role="heading" aria-level={3} aria-label={labels[section.level]} style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 'var(--apple-space-2)' }}>
                <strong>{labels[section.level]}</strong><span>{section.rows.length}</span>
              </div>
              {rows.map(({ group }) => {
                const key = `library:${group.id}`
                const parent = byId.get(group.parentGroupId ?? 0)
                const categoryPath = categoryIndex.path(group.categoryId)
                const location = [categoryPath, ...tree.pathIds(group.id).map((id) => byId.get(id)?.name)].filter(Boolean).join(' › ')
                const context = parent ? `${repeatedNames.has(parent.name) ? `${categoryPath} › ` : ''}${parent.name}` : repeatedNames.has(group.name) ? categoryPath : ''
                const count = canContainMaterialGroups(group) ? `${group.moduleCount ?? 0} 个小库` : `${group.enabledCount ?? 0} 条素材`
                const details = canContainMaterialGroups(group) ? `${count} · ${group.aggregateEnabledCount ?? 0} 条可用素材` : `${group.enabledCount ?? 0} 条可用 / ${group.itemCount} 条素材`
                const available = selectable(key)
                const summary = available ? [context, count].filter(Boolean).join(' · ') : '暂无可用素材'
                // 整卡仍可多选；选择状态只通过红色边框表达，不再附加方框和对号。
                return <article key={group.id} data-generation-node-level={section.level} className={selectedKeys.has(key) ? 'material-library-card selected' : 'material-library-card'}>
                  <MaterialLibraryCardButton className="generator-source-group" group={group} summary={summary} nameSuffix={pinnedGroupIds.has(group.id) ? <> <Pin size={12} aria-label="已置顶" /></> : undefined} role="checkbox" aria-checked={selectedKeys.has(key)} aria-description={location} disabled={!available} title={[location, !available ? '暂无可用素材' : details, group.description].filter(Boolean).join('\n')} onClick={() => select(key)} />
                  {onContentSource && canContainMaterialGroups(group) ? <div className="button-row">
                  {canStoreMaterialItems(group) ? <NativeButton disabled={!isMaterialGroupUsable(group, byId)} onClick={() => onContentSource({ kind: 'group', groupId: group.id, categoryId: group.categoryId ?? null, version: 2, contentScope: 'self' })}>本库素材</NativeButton> : null}
                  <NativeButton disabled={!isMaterialGroupUsable(group, byId)} onClick={() => onContentSource({ kind: 'group', groupId: group.id, categoryId: group.categoryId ?? null, version: 2, contentScope: 'subtree' })}>本库及全部子库</NativeButton>
                </div> : null}
              </article>
              })}
            </Fragment> : null
          })}
          {reviewing && !ids.length ? <div className="generator-source-empty">尚未选择范围</div> : !reviewing && !filtered.length ? <div className="generator-source-empty">{query ? '没有匹配的素材库' : '当前目录没有素材库'}<NativeButton onClick={() => { setQuery(''); browse('all') }}>查看全部素材库</NativeButton></div> : null}
        </div>
        {(reviewing ? ids.length : filtered.length) > visible ? <NativeButton className="load-more-button" onClick={() => setVisible((value) => value + MATERIAL_LIBRARY_PAGE_SIZE)}>继续显示候选</NativeButton> : null}
      </div>
    </div>
  </>
}