import { Files, Folder, Layers } from 'lucide-react'
import { isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { CategoryOutlineNode } from '../ui/categoryOutlineModel'
import type { MaterialGroup } from './appSupport'
import { orderMaterialGroups } from './materialGroupOrdering'

const categoryMarker = { icon: Folder, label: '分类' }
const libraryMarker = { icon: Layers, label: '一级库' }
const moduleMarker = { icon: Files, label: '二级库' }

export function materialLibraryOutlineIndex(groups: MaterialGroup[], pinnedIds: number[], orderIds: number[]) {
  const groupById = new Map(groups.map((group) => [group.id, group]))
  const children = new Map<string, MaterialGroup[]>()
  // 目录沿用已保存的库顺序；一次分组即可供桌面树和移动端逐层浏览使用。
  for (const group of orderMaterialGroups(groups, pinnedIds, orderIds)) {
    if (!isMaterialGroupUsable(group, groupById)) continue
    const parent = group.parentGroupId != null ? `library:${group.parentGroupId}`
      : group.categoryId != null ? `category:${group.categoryId}` : 'unclassified'
    const siblings = children.get(parent) ?? []
    siblings.push(group)
    children.set(parent, siblings)
  }
  return { groupById, children }
}

export function materialLibraryOutlineNodes(
  categories: CategoryOutlineNode[],
  children: ReadonlyMap<string, MaterialGroup[]>,
  isExpanded: (key: string) => boolean,
) {
  const nodes: CategoryOutlineNode[] = []
  // 子树必须连续，折叠时通用目录组件才能按缩进跳过整条分支。
  for (const category of categories) {
    const libraries = children.get(category.key) ?? []
    nodes.push({ ...category, hasChildren: category.hasChildren || libraries.length > 0, marker: categoryMarker })
    for (const library of libraries) {
      const key = `library:${library.id}`
      const modules = children.get(key) ?? []
      const path = `${category.path ?? category.label} › ${library.name}`
      nodes.push({ key, parentKey: category.key, depth: category.depth + 1, label: library.name, path, marker: libraryMarker,
        hasChildren: modules.length > 0, expanded: isExpanded(key), draggable: false })
      for (const module of modules) {
        nodes.push({ key: `library:${module.id}`, parentKey: key, depth: category.depth + 2, label: module.name,
          path: `${path} › ${module.name}`, marker: moduleMarker, hasChildren: false, expanded: false, draggable: false })
      }
    }
  }
  return nodes
}