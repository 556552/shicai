import type { MaterialCategory, MaterialGroup } from './modules/appSupport'

export type MaterialCategoryFilter = 'all' | 'unclassified' | number

export type MaterialCategoryTreeRow = {
  category: MaterialCategory
  depth: number
  hasChildren: boolean
}

export function materialCategoryChildren(categories: MaterialCategory[]) {
  const knownIds = new Set(categories.map((category) => category.id))
  const children = new Map<number | null, MaterialCategory[]>()
  for (const category of categories) {
    const parentId = category.parentId != null && knownIds.has(category.parentId) && category.parentId !== category.id
      ? category.parentId
      : null
    const siblings = children.get(parentId) ?? []
    siblings.push(category)
    children.set(parentId, siblings)
  }
  for (const siblings of children.values()) {
    siblings.sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || left.id - right.id)
  }
  return children
}

/** Flattens only expanded branches and guards malformed cycles without limiting valid hierarchy depth. */
export function visibleMaterialCategoryRows(categories: MaterialCategory[], expandedIds: ReadonlySet<number>) {
  const children = materialCategoryChildren(categories)
  const rows: MaterialCategoryTreeRow[] = []
  const stack = [...(children.get(null) ?? [])].reverse().map((category) => ({ category, depth: 0 }))
  const visited = new Set<number>()
  while (stack.length) {
    const current = stack.pop()
    if (!current || visited.has(current.category.id)) continue
    visited.add(current.category.id)
    const descendants = children.get(current.category.id) ?? []
    rows.push({ category: current.category, depth: current.depth, hasChildren: descendants.length > 0 })
    if (!expandedIds.has(current.category.id)) continue
    for (let index = descendants.length - 1; index >= 0; index -= 1) {
      stack.push({ category: descendants[index], depth: current.depth + 1 })
    }
  }
  return rows
}

export function materialCategoryDescendantIds(categories: MaterialCategory[], categoryId: number) {
  const children = materialCategoryChildren(categories)
  const ids = new Set<number>()
  const stack = [categoryId]
  while (stack.length) {
    const id = stack.pop()
    if (id === undefined || ids.has(id)) continue
    ids.add(id)
    for (const child of children.get(id) ?? []) stack.push(child.id)
  }
  return ids
}

export function materialCategoryPath(categories: MaterialCategory[], categoryId: number | null | undefined) {
  if (categoryId == null) return '未分类'
  const byId = new Map(categories.map((category) => [category.id, category]))
  const names: string[] = []
  const visited = new Set<number>()
  let current = byId.get(categoryId)
  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    names.unshift(current.name)
    current = current.parentId == null ? undefined : byId.get(current.parentId)
  }
  return names.join(' › ') || '未分类'
}

export function materialGroupsForCategory(
  groups: MaterialGroup[],
  filter: MaterialCategoryFilter,
  categories: MaterialCategory[] = [],
  includeDescendants = true,
) {
  if (filter === 'all') return groups
  if (filter === 'unclassified') return groups.filter((group) => group.categoryId == null)
  if (!includeDescendants) return groups.filter((group) => group.categoryId === filter)
  if (!categories.length) return groups.filter((group) => group.categoryId === filter)
  const categoryIds = materialCategoryDescendantIds(categories, filter)
  return groups.filter((group) => group.categoryId != null && categoryIds.has(group.categoryId))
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
