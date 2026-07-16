import type { MaterialGroup } from './modules/appSupport'

export type MaterialCategoryFilter = 'all' | 'unclassified' | number

export function materialGroupsForCategory(groups: MaterialGroup[], filter: MaterialCategoryFilter) {
  if (filter === 'all') return groups
  if (filter === 'unclassified') return groups.filter((group) => group.categoryId == null)
  return groups.filter((group) => group.categoryId === filter)
}

export function toggleMaterialGroupSelection(selectedIds: Set<number>, groupId: number) {
  const next = new Set(selectedIds)
  if (next.has(groupId)) next.delete(groupId)
  else next.add(groupId)
  return next
}

export function categoryIdForNewGroup(filter: MaterialCategoryFilter) {
  return typeof filter === 'number' ? filter : null
}
