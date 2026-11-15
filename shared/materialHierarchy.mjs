import { activeMaterialGroup, canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, normalizeMaterialGroupMode } from './materialGroupTree.mjs'
export { canContainMaterialGroups, canStoreMaterialItems, createMaterialGroupIndex, materialContentGroupIds, normalizeMaterialGroupMode } from './materialGroupTree.mjs'

const groupMode = (group) => normalizeMaterialGroupMode(group?.contentMode)

/** 是否能包含子库与所在层级无关；混合库同时保留本库内容。 */
export function isMaterialGroupContainer(group) {
  return canContainMaterialGroups(group)
}

export function isMaterialGroupUsable(group, byId) {
  if (!activeMaterialGroup(group)) return false
  if (!byId) return true
  const visited = new Set([group.id])
  let current = group
  while (current.parentGroupId != null) {
    const parent = byId.get(current.parentGroupId)
    if (!activeMaterialGroup(parent) || !canContainMaterialGroups(parent) || visited.has(parent.id)) return false
    visited.add(parent.id)
    current = parent
  }
  return true
}

export function materialHierarchyAvailable(group) {
  if (!isMaterialGroupUsable(group)) return false
  if (canStoreMaterialItems(group) && (group.enabledCount ?? 0) > 0) return true
  return canContainMaterialGroups(group) && (group.aggregateEnabledCount ?? 0) > 0 && (group.availableModuleCount ?? 0) > 0
}

/** 顶层抽库保留旧约定；下级容器可继续逐层抽取，末端库仍需有可用素材。 */
export function materialHierarchyNodeAvailable(group, target) {
  if (target === 'category') return group?.nodeKind === 'category' && activeMaterialGroup({ ...group, nodeKind: undefined })
  if (target === 'library') return Boolean(group && group.parentGroupId == null && isMaterialGroupUsable(group))
  return materialHierarchyAvailable(group)
}

/** 目录筛选负责分类和库形式，抽样资格由对应阶段决定。 */
export function materialHierarchyLibraries(groups, categoryIds, mode = 'modules') {
  const index = createMaterialGroupIndex(groups)
  return groups.filter((group) => group.parentGroupId == null && index.isUsable(group.id)
    && (mode === 'all' || groupMode(group) === mode)
    && (categoryIds === null ? group.categoryId == null : group.categoryId != null && categoryIds.has(group.categoryId)))
}

export function materialHierarchyModules(groups, parentId) {
  const index = createMaterialGroupIndex(groups)
  if (!canContainMaterialGroups(index.byId.get(parentId)) || !index.isUsable(parentId)) return []
  return index.childrenOf(parentId, true)
}

/** 节点来源决定本轮抽取层级；旧的单分类和单父库协议继续使用原目标。 */
export function materialHierarchySourceTarget(source) {
  if (source?.kind === 'categories') return 'category'
  if (source?.kind === 'category') return 'library'
  if (source?.kind === 'library') return 'module'
  if (source?.kind === 'selection' && ['library', 'module'].includes(source.target)) return source.target
  throw new Error('节点生成范围不支持')
}

/** 前后端都从一份目录派生候选，多分类或跨父库选择不增加查询次数。 */
export function materialHierarchySourceCandidates(groups, categories, source) {
  const target = materialHierarchySourceTarget(source)
  if (source.kind === 'categories') {
    const selected = new Set(source.categoryIds)
    const byId = new Map(categories.map((category) => [category.id, category]))
    if ([...selected].some((id) => !Number.isSafeInteger(id) || id <= 0 || !byId.has(id))) throw new Error('已选分类不存在或不可用，请重新选择')
    return categories.filter((category) => selected.has(category.id)).map((category) => ({ ...category, nodeKind: 'category' }))
  }
  const index = createMaterialGroupIndex(groups)
  const byId = index.byId
  if (source.kind === 'selection') {
    const selected = new Set(source.groupIds)
    for (const id of selected) {
      const group = byId.get(id)
      const correctLevel = target === 'library' ? group?.parentGroupId == null : group?.parentGroupId != null
      if (!correctLevel || !index.isUsable(group?.id) || !materialHierarchyNodeAvailable(group, target)) {
        throw new Error('已选节点中包含层级不匹配或不可用的素材库，请重新选择')
      }
    }
    return groups.filter((group) => selected.has(group.id))
  }
  if (source.kind === 'library') {
    const parent = byId.get(source.groupId)
    if (!isMaterialGroupContainer(parent) || !index.isUsable(parent?.id)) throw new Error('父素材库不可用或不是模块式素材库')
    return materialHierarchyModules(groups, parent.id)
  }
  if (source.categoryId === null) return materialHierarchyLibraries(groups, null, source.contentMode ?? 'modules')
  const categoryById = new Map(categories.map((category) => [category.id, category]))
  if (!categoryById.has(source.categoryId)) throw new Error('已选分类不存在或不可用，请重新选择')
  const selected = new Set([source.categoryId])
  if (source.includeDescendants !== false) {
    const children = new Map()
    for (const category of categories) {
      const siblings = children.get(category.parentId) ?? []
      siblings.push(category.id)
      children.set(category.parentId, siblings)
    }
    const pending = [...(children.get(source.categoryId) ?? [])]
    while (pending.length) {
      const id = pending.pop()
      if (selected.has(id)) throw new Error('分类层级存在循环，无法安全生成')
      selected.add(id)
      pending.push(...(children.get(id) ?? []))
    }
  }
  return materialHierarchyLibraries(groups, selected, source.contentMode ?? 'modules')
}

/** null/undefined 是动态全池，[] 是明确空池；失效选择单列返回，调用方不能默默改抽其余候选。 */
export function resolveMaterialHierarchySelection(candidates, selectedIds, target) {
  const available = candidates.filter((group) => materialHierarchyNodeAvailable(group, target))
  if (selectedIds == null) return { nodes: available, unavailableIds: [] }
  const selected = new Set(selectedIds)
  const availableIds = new Set(available.map((group) => group.id))
  return { nodes: available.filter((group) => selected.has(group.id)),
    unavailableIds: [...selected].filter((id) => !availableIds.has(id)) }
}

/** 自底向上各聚合一次；本库数量不改写，分类和子树汇总支持任意深度。 */
export function projectMaterialGroupHierarchy(groups) {
  const index = createMaterialGroupIndex(groups)
  const totals = new Map()
  for (let position = index.order.length - 1; position >= 0; position--) {
    const group = index.order[position]
    const children = index.childrenOf(group.id, true)
    let itemCount = canStoreMaterialItems(group) ? group.itemCount ?? 0 : 0
    let enabledCount = canStoreMaterialItems(group) ? group.enabledCount ?? 0 : 0
    let availableModuleCount = 0
    for (const child of children) {
      const childTotals = totals.get(child.id)
      itemCount += childTotals?.aggregateItemCount ?? 0
      enabledCount += childTotals?.aggregateEnabledCount ?? 0
      if ((childTotals?.aggregateEnabledCount ?? 0) > 0) availableModuleCount++
    }
    totals.set(group.id, { moduleCount: children.length, availableModuleCount,
      aggregateItemCount: itemCount, aggregateEnabledCount: enabledCount })
  }
  return groups.map((group) => ({ ...group,
    categoryId: index.depthOf(group.id) == null ? group.categoryId : index.categoryIdOf(group.id),
    ...(totals.get(group.id) ?? { moduleCount: 0, availableModuleCount: 0,
      aggregateItemCount: canStoreMaterialItems(group) ? group.itemCount ?? 0 : 0,
      aggregateEnabledCount: canStoreMaterialItems(group) ? group.enabledCount ?? 0 : 0 }),
  }))
}