import { canContainMaterialGroups, createMaterialGroupIndex } from '../../shared/materialHierarchy.mjs'
import type { CategoryOutlineNode } from '../ui/categoryOutlineModel'
import type { MaterialGroup } from './appSupport'
import { MaterialCategoryIcon, MaterialCategoryOpenIcon, MaterialLibraryIcon, MaterialModuleIcon } from './materialOutlineIcons'
import { orderMaterialGroups } from './materialGroupOrdering'
import { sortMaterialLibraryGroups, type MaterialLibrarySort } from './materialLibraryView'

const categoryMarker = { icon: MaterialCategoryIcon, expandedIcon: MaterialCategoryOpenIcon, label: '分类' }
const libraryMarker = { icon: MaterialLibraryIcon, label: '素材库' }
const moduleMarker = { icon: MaterialModuleIcon, label: '素材库' }

export function materialLibraryOutlineIndex(groups: MaterialGroup[], pinnedIds: number[], orderIds: number[], sort: MaterialLibrarySort = 'manual') {
  const hierarchy = createMaterialGroupIndex(groups)
  const groupById = hierarchy.byId
  const children = new Map<string, MaterialGroup[]>()
  const manualOrder = orderMaterialGroups(groups, pinnedIds, orderIds)
  const ordered = sort === 'manual' ? manualOrder : sortMaterialLibraryGroups(manualOrder, sort, new Set(pinnedIds))
  // 左右目录沿用同一排序口径；一次分组即可供桌面树和移动端逐层浏览使用。
  for (const group of ordered) {
    if (!hierarchy.isUsable(group.id)) continue
    const parent = group.parentGroupId != null ? `library:${group.parentGroupId}`
      : group.categoryId != null ? `category:${group.categoryId}` : 'unclassified'
    const siblings = children.get(parent) ?? []
    siblings.push(group)
    children.set(parent, siblings)
  }
  return { groupById, children, hierarchy }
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
    const pending = libraries.map((group) => ({ group, parentKey: category.key, depth: category.depth + 1, parentPath: category.path ?? category.label })).reverse()
    const visited = new Set<string>()
    while (pending.length) {
      const { group, parentKey, depth, parentPath } = pending.pop()!
      const key = `library:${group.id}`
      if (visited.has(key)) continue
      visited.add(key)
      const descendants = children.get(key) ?? []
      const path = `${parentPath} › ${group.name}`
      nodes.push({ key, parentKey, depth, label: group.name, path, marker: canContainMaterialGroups(group) ? libraryMarker : moduleMarker,
        hasChildren: descendants.length > 0, childNavigationLabel: '子库', expanded: isExpanded(key), draggable: reorderLibraries })
      for (let index = descendants.length - 1; index >= 0; index -= 1) {
        pending.push({ group: descendants[index], parentKey: key, depth: depth + 1, parentPath: path })
      }
    }
  }
  return nodes
}