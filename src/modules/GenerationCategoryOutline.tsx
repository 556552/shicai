import { Check, Folder, Layers, Pin, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { MaterialCategoryIndex, MaterialCategoryTreeRow } from '../materialLibraryCategories'
import { CategoryOutline } from '../ui/CategoryOutline'
import type { CategoryOutlineNode } from '../ui/categoryOutlineModel'
import type { MaterialGroup } from './appSupport'

export type GenerationCategoryKey = `category:${number}` | 'unclassified'

type Props = {
  categoryIndex: MaterialCategoryIndex
  categoryRows: MaterialCategoryTreeRow[]
  groups: MaterialGroup[]
  groupById: ReadonlyMap<number, MaterialGroup>
  pinnedCategoryIds: ReadonlySet<number>
  pinnedGroupIds: ReadonlySet<number>
  selectedKey: GenerationCategoryKey
  onSelect: (key: GenerationCategoryKey) => void
}

function outlineLabel(label: string, Icon: LucideIcon) {
  return (
    <span className="category-outline-label" style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--apple-space-1)', whiteSpace: 'normal' }}>
      <Icon size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span>
    </span>
  )
}

/** 分类是抽取范围，库和模块作为该范围的目录内容供浏览。 */
export function GenerationCategoryOutline({ categoryIndex, categoryRows, groups, groupById, pinnedCategoryIds, pinnedGroupIds, selectedKey, onSelect }: Props) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const navigationRef = useRef<HTMLElement>(null)
  const catalog = useMemo(() => {
    const libraries = new Map<number | null, MaterialGroup[]>()
    const modules = new Map<number | null, MaterialGroup[]>()
    // 按现有库顺序单次建索引，避免展开每一层时反复扫描全部素材库。
    for (const group of groups) {
      if (!isMaterialGroupUsable(group, groupById)) continue
      const index = group.parentGroupId == null ? libraries : modules
      const id = group.parentGroupId ?? group.categoryId ?? null
      const siblings = index.get(id) ?? []
      siblings.push(group)
      index.set(id, siblings)
    }

    const nodes: CategoryOutlineNode[] = []
    function addLibraries(categoryId: number | null, parentKey: GenerationCategoryKey, depth: number) {
      for (const library of libraries.get(categoryId) ?? []) {
        const key = `library:${library.id}`
        const children = modules.get(library.id) ?? []
        const path = `${categoryIndex.path(categoryId)} › ${library.name}`
        nodes.push({ key, parentKey, depth, expanded: true, hasChildren: children.length > 0, selectable: false,
          label: library.name, path, content: outlineLabel(library.name, Layers), description: '素材库',
          meta: pinnedGroupIds.has(library.id) ? <Pin size={12} aria-label="已置顶" /> : undefined })
        for (const module of children) {
          nodes.push({ key: `module:${module.id}`, parentKey: key, depth: depth + 1, expanded: true, hasChildren: false, selectable: false,
            label: module.name, path: `${path} › ${module.name}`, content: outlineLabel(module.name, Layers), description: '模块素材库',
            meta: pinnedGroupIds.has(module.id) ? <Pin size={12} aria-label="已置顶" /> : undefined })
        }
      }
    }

    nodes.push({ key: 'unclassified', parentKey: null, depth: 0, expanded: true, hasChildren: libraries.has(null), label: '未分类', content: outlineLabel('未分类', Folder) })
    addLibraries(null, 'unclassified', 1)
    for (const { category, depth, hasChildren } of categoryRows) {
      const key: GenerationCategoryKey = `category:${category.id}`
      nodes.push({ key, parentKey: depth === 0 ? null : `category:${category.parentId}`, depth, expanded: true,
        hasChildren: hasChildren || libraries.has(category.id), label: category.name, path: categoryIndex.path(category.id), content: outlineLabel(category.name, Folder),
        meta: pinnedCategoryIds.has(category.id) ? <Pin size={12} aria-label="已置顶" /> : undefined })
      addLibraries(category.id, key, depth + 1)
    }
    return nodes
  }, [categoryIndex, categoryRows, groups, groupById, pinnedCategoryIds, pinnedGroupIds])
  const nodes = useMemo(() => catalog.map((node) => {
    const expanded = !collapsed.has(node.key)
    if (node.key === selectedKey) return { ...node, expanded, meta: <>{node.meta}<Check size={16} aria-hidden="true" /></> }
    return expanded ? node : { ...node, expanded }
  }), [catalog, collapsed, selectedKey])

  // 打开长目录时定位已选分类，之后由用户控制滚动位置。
  useEffect(() => {
    navigationRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [])

  return (
    <nav ref={navigationRef} aria-label="分类与素材库目录">
      <CategoryOutline ariaLabel="生成范围分类" className="generator-category-outline" density="comfortable" treeOnly
        nodes={nodes} selectedKey={selectedKey} onSelect={(key) => onSelect(key as GenerationCategoryKey)}
        onToggle={(key) => setCollapsed((previous) => {
          const next = new Set(previous)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          return next
        })}
      />
    </nav>
  )
}