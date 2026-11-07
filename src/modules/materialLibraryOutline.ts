import { isMaterialGroupUsable } from '../../shared/materialHierarchy.mjs'
import type { CategoryOutlineNode } from '../ui/categoryOutlineModel'
import type { MaterialGroup } from './appSupport'
import { MaterialCategoryIcon, MaterialCategoryOpenIcon, MaterialLibraryIcon, MaterialModuleIcon } from './materialOutlineIcons'
import { orderMaterialGroups } from './materialGroupOrdering'
import { sortMaterialLibraryGroups, type MaterialLibrarySort } from './materialLibraryView'

const categoryMarker = { icon: MaterialCategoryIcon, expandedIcon: MaterialCategoryOpenIcon, label: '分类' }
const libraryMarker = { icon: MaterialLibraryIcon, label: '一级库' }
const moduleMarker = { icon: MaterialModuleIcon, label: '二级库' }

export function materialLibraryOutlineIndex(groups: MaterialGroup[], pinnedIds: number[], orderIds: number[], sort: MaterialLibrarySort = 'manual') {
  const groupById = new Map(groups.map((group) => [group.id, group]))
  const children = new Map<string, MaterialGroup[]>()
  const manualOrder = orderMaterialGroups(groups, pinnedIds, orderIds)
  const ordered = sort === 'manual' ? manualOrder : sortMaterialLibraryGroups(manualOrder, sort, new Set(pinnedIds))
  // 左右目录沿用同一排序口径；一次分组即可供桌面树和移动端逐层浏览使用。
  for (const group of ordered) {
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
  reorderLibraries = false,
) {
  const nodes: CategoryOutlineNode[] = []
  // 子树必须连续，折叠时通用目录组件才能按缩进跳过整条分支。
  for (const category of categories) {
    const libraries = children.get(category.key) ?? []
    nodes.push({ ...category, hasChildren: category.hasChildren || libraries.length > 0, marker: categoryMarker,
      childNavigationLabel: category.hasChildren ? undefined : '素材库' })
    for (const library of libraries) {
      const key = `library:${library.id}`
      const modules = children.get(key) ?? []
      const path = `${category.path ?? category.label} › ${library.name}`
      nodes.push({ key, parentKey: category.key, depth: category.depth + 1, label: library.name, path, marker: libraryMarker,
        hasChildren: modules.length > 0, childNavigationLabel: '子库', expanded: isExpanded(key), draggable: reorderLibraries })
      for (const module of modules) {
        nodes.push({ key: `library:${module.id}`, parentKey: key, depth: category.depth + 2, label: module.name,
          path: `${path} › ${module.name}`, marker: moduleMarker, hasChildren: false, expanded: false, draggable: reorderLibraries })
      }
    }
  }
  return nodes
}