import type { MaterialCategory, MaterialGroup } from './modules/appSupport'

export type MaterialCategoryFilter = 'all' | 'unclassified' | number

export type MaterialCategoryTreeRow = {
  category: MaterialCategory
  depth: number
  hasChildren: boolean
}

export type MaterialCategoryIndex = {
  children: ReadonlyMap<number | null, readonly MaterialCategory[]>
  descendantIds: (categoryId: number) => Set<number>
  hasDescendant: (categoryId: number, descendantId: number) => boolean
  hasChildren: (categoryId: number) => boolean
  path: (categoryId: number | null | undefined) => string
  visibleRows: (expandedIds: ReadonlySet<number>) => MaterialCategoryTreeRow[]
}

/** Shares category maps across one render while keeping descendant sets on demand to bound memory. */
export function createMaterialCategoryIndex(
  categories: MaterialCategory[],
  pinnedCategoryIds: ReadonlySet<number> = new Set(),
): MaterialCategoryIndex {
  const knownIds = new Set(categories.map((category) => category.id))
  const byId = new Map(categories.map((category) => [category.id, category]))
  const children = new Map<number | null, MaterialCategory[]>()
  const parentIds = new Map<number, number | null>()
  for (const category of categories) {
    const parentId = category.parentId != null && knownIds.has(category.parentId) && category.parentId !== category.id
      ? category.parentId
      : null
    parentIds.set(category.id, parentId)
    const siblings = children.get(parentId) ?? []
    siblings.push(category)
    children.set(parentId, siblings)
  }
  for (const siblings of children.values()) {
    // 置顶只改变同级展示顺序，保留树结构及取消置顶后的持久化顺序。
    siblings.sort((left, right) => Number(pinnedCategoryIds.has(right.id)) - Number(pinnedCategoryIds.has(left.id))
      || (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || left.id - right.id)
  }
  const pathCache = new Map<number, string>()
  const stablePathIds = new Set<number>()
  const entryOrder = new Map<number, number>()
  const exitOrder = new Map<number, number>()
  let traversalOrder = 0
  for (const root of children.get(null) ?? []) {
    const stack: Array<{ category: MaterialCategory; exiting: boolean }> = [{ category: root, exiting: false }]
    while (stack.length) {
      const current = stack.pop()
      if (!current) continue
      if (current.exiting) {
        exitOrder.set(current.category.id, traversalOrder)
        traversalOrder += 1
        continue
      }
      if (entryOrder.has(current.category.id)) continue
      entryOrder.set(current.category.id, traversalOrder)
      traversalOrder += 1
      stack.push({ category: current.category, exiting: true })
      const descendants = children.get(current.category.id) ?? []
      for (let index = descendants.length - 1; index >= 0; index -= 1) {
        stack.push({ category: descendants[index], exiting: false })
      }
    }
  }

  const path = (categoryId: number | null | undefined) => {
    if (categoryId == null) return '未分类'
    const cached = pathCache.get(categoryId)
    if (cached !== undefined) return cached
    const trail: MaterialCategory[] = []
    const visited = new Set<number>()
    let current = byId.get(categoryId)
    let prefix = ''
    let cyclic = false
    while (current) {
      if (stablePathIds.has(current.id)) {
        prefix = pathCache.get(current.id) ?? ''
        break
      }
      if (visited.has(current.id)) {
        cyclic = true
        break
      }
      visited.add(current.id)
      trail.push(current)
      current = current.parentId == null ? undefined : byId.get(current.parentId)
    }
    if (cyclic) {
      const resolved = trail.map((category) => category.name).reverse().join(' › ') || '未分类'
      // 循环中每个起点的旧路径语义不同，只缓存本次查询节点。
      pathCache.set(categoryId, resolved)
      return resolved
    }
    let resolved = prefix
    for (let index = trail.length - 1; index >= 0; index -= 1) {
      const category = trail[index]
      resolved = resolved ? `${resolved} › ${category.name}` : category.name
      pathCache.set(category.id, resolved)
      stablePathIds.add(category.id)
    }
    return pathCache.get(categoryId) ?? '未分类'
  }

  const descendantIds = (categoryId: number) => {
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

  const hasDescendant = (categoryId: number, descendantId: number) => {
    const categoryEntry = entryOrder.get(categoryId)
    const categoryExit = exitOrder.get(categoryId)
    const descendantEntry = entryOrder.get(descendantId)
    const descendantExit = exitOrder.get(descendantId)
    if (categoryEntry !== undefined && categoryExit !== undefined && descendantEntry !== undefined && descendantExit !== undefined) {
      return categoryEntry <= descendantEntry && categoryExit >= descendantExit
    }
    // 无根循环不在正常 DFS 区间中，仅对异常数据回退父链判定。
    const visited = new Set<number>()
    let currentId: number | null | undefined = descendantId
    while (currentId != null && !visited.has(currentId)) {
      if (currentId === categoryId) return true
      visited.add(currentId)
      currentId = parentIds.get(currentId)
    }
    return false
  }

  const visibleRows = (expandedIds: ReadonlySet<number>) => {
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

  return {
    children,
    descendantIds,
    hasDescendant,
    hasChildren: (categoryId) => (children.get(categoryId) ?? []).length > 0,
    path,
    visibleRows,
  }
}

export function materialCategoryChildren(categories: MaterialCategory[]) {
  return createMaterialCategoryIndex(categories).children
}

/** Flattens only expanded branches and guards malformed cycles without limiting valid hierarchy depth. */
export function visibleMaterialCategoryRows(
  categories: MaterialCategory[],
  expandedIds: ReadonlySet<number>,
  categoryIndex = createMaterialCategoryIndex(categories),
) {
  return categoryIndex.visibleRows(expandedIds)
}

export function materialCategoryDescendantIds(
  categories: MaterialCategory[],
  categoryId: number,
  categoryIndex = createMaterialCategoryIndex(categories),
) {
  return categoryIndex.descendantIds(categoryId)
}

export function materialCategoryPath(
  categories: MaterialCategory[],
  categoryId: number | null | undefined,
  categoryIndex = createMaterialCategoryIndex(categories),
) {
  return categoryIndex.path(categoryId)
}

export function materialGroupsForCategory(
  groups: MaterialGroup[],
  filter: MaterialCategoryFilter,
  categories: MaterialCategory[] = [],
  includeDescendants = true,
  categoryIndex?: MaterialCategoryIndex,
) {
  if (filter === 'all') return groups
  if (filter === 'unclassified') return groups.filter((group) => group.categoryId == null)
  if (!includeDescendants) return groups.filter((group) => group.categoryId === filter)
  if (!categories.length) return groups.filter((group) => group.categoryId === filter)
  const categoryIds = (categoryIndex ?? createMaterialCategoryIndex(categories)).descendantIds(filter)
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
