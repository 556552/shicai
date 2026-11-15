const MODES = new Set(['direct', 'modules', 'mixed'])

export function normalizeMaterialGroupMode(value) {
  return value == null ? 'direct' : MODES.has(value) ? value : null
}

export function canStoreMaterialItems(group) {
  const mode = group && group.nodeKind !== 'category' && normalizeMaterialGroupMode(group.contentMode)
  return mode === 'direct' || mode === 'mixed'
}

export function canContainMaterialGroups(group) {
  const mode = group && group.nodeKind !== 'category' && normalizeMaterialGroupMode(group.contentMode)
  return mode === 'modules' || mode === 'mixed'
}

export function activeMaterialGroup(group) {
  return Boolean(group && group.nodeKind !== 'category' && Number.isSafeInteger(group.id) && group.id > 0
    && normalizeMaterialGroupMode(group.contentMode) && !group.archived && !group.deletedAt)
}

/** 父关系只建一次索引；迭代计算祖先状态和深度，长链不会耗尽调用栈。 */
export function createMaterialGroupIndex(groups) {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const children = new Map()
  for (const group of groups) {
    const parentId = group.parentGroupId ?? null
    const siblings = children.get(parentId) ?? []
    siblings.push(group)
    children.set(parentId, siblings)
  }
  const roots = children.get(null) ?? []
  const metadata = new Map()
  const order = []
  const pending = roots.slice().reverse().map((group) => ({ group, depth: 0, valid: true, usable: true, categoryId: group.categoryId }))
  while (pending.length) {
    const entry = pending.pop()
    const { group, depth, categoryId } = entry
    if (metadata.has(group.id)) continue
    const valid = entry.valid && Number.isSafeInteger(group.id) && group.id > 0 && Boolean(normalizeMaterialGroupMode(group.contentMode))
    const usable = valid && entry.usable && activeMaterialGroup(group)
    metadata.set(group.id, { depth, categoryId, valid, usable })
    order.push(group)
    const descendants = children.get(group.id) ?? []
    for (let index = descendants.length - 1; index >= 0; index--) {
      pending.push({ group: descendants[index], depth: depth + 1, categoryId,
        valid: valid && canContainMaterialGroups(group), usable })
    }
  }
  const isUsable = (id) => metadata.get(id)?.usable === true
  const childrenOf = (id, usableOnly = false) => usableOnly
    ? (children.get(id) ?? []).filter((group) => isUsable(group.id)) : children.get(id) ?? []
  const pathIds = (id) => {
    const path = []
    const visited = new Set()
    let current = byId.get(id)
    while (current) {
      if (visited.has(current.id)) return []
      visited.add(current.id)
      path.push(current.id)
      if (current.parentGroupId == null) return path.reverse()
      current = byId.get(current.parentGroupId)
    }
    return []
  }
  const descendantIds = (id, { includeSelf = false, usableOnly = false } = {}) => {
    const found = new Set()
    const visited = new Set(includeSelf ? [] : [id])
    const stack = includeSelf ? [id] : childrenOf(id).map((group) => group.id).reverse()
    while (stack.length) {
      const current = stack.pop()
      if (visited.has(current) || !byId.has(current)) continue
      visited.add(current)
      if (usableOnly && !isUsable(current)) continue
      found.add(current)
      const descendants = childrenOf(current)
      for (let index = descendants.length - 1; index >= 0; index--) stack.push(descendants[index].id)
    }
    return found
  }
  return { byId, children, roots, order, childrenOf, pathIds, isUsable, descendantIds,
    ancestorIds: (id) => pathIds(id).slice(0, -1),
    depthOf: (id) => metadata.get(id)?.depth ?? null,
    categoryIdOf: (id) => metadata.get(id)?.categoryId,
    // 提交时仍由服务端事务重验；前端只负责阻止明显无效的目标。
    canAttach: (id, parentId) => byId.has(id) && (parentId == null || (
      isUsable(parentId) && canContainMaterialGroups(byId.get(parentId)) && !pathIds(parentId).includes(id)
    )),
  }
}

/** 内容范围先去重实体库，再交给既有素材权重/配额；children 保留旧的一层语义。 */
export function materialContentGroupIds(groups, rootIds, { scope = 'self', includeSelf = true } = {}) {
  const index = createMaterialGroupIndex(groups)
  const selected = new Set()
  const visited = new Set()
  const pending = []
  for (const id of rootIds) {
    if (!index.isUsable(id)) continue
    if (includeSelf) selected.add(id)
    if (scope === 'children') for (const child of index.childrenOf(id, true)) selected.add(child.id)
    if (scope === 'subtree') pending.push(id)
  }
  while (pending.length) {
    const id = pending.pop()
    if (visited.has(id)) continue
    visited.add(id)
    for (const child of index.childrenOf(id, true)) {
      selected.add(child.id)
      pending.push(child.id)
    }
  }
  return groups.filter((group) => selected.has(group.id) && index.isUsable(group.id) && canStoreMaterialItems(group)).map((group) => group.id)
}