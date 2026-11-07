const groupMode = (group) => group?.contentMode ?? 'direct'
const activeGroup = (group) => Boolean(group && Number.isSafeInteger(group.id) && group.id > 0 && !group.archived && !group.deletedAt)

/** 形式只描述固定两级：根容器下可放直接承载素材的模块，不扩展为任意深树。 */
export function isMaterialGroupContainer(group) {
  return Boolean(group && group.parentGroupId == null && groupMode(group) === 'modules')
}

export function isMaterialGroupUsable(group, byId) {
  if (group?.nodeKind === 'category' || !activeGroup(group) || !['direct', 'modules'].includes(groupMode(group))) return false
  if (group.parentGroupId == null) return true
  if (groupMode(group) !== 'direct') return false
  if (!byId) return true
  const parent = byId.get(group.parentGroupId)
  return activeGroup(parent) && isMaterialGroupContainer(parent)
}

export function materialHierarchyAvailable(group) {
  if (!isMaterialGroupUsable(group)) return false
  return isMaterialGroupContainer(group)
    ? (group.aggregateEnabledCount ?? 0) > 0 && (group.availableModuleCount ?? 0) > 0
    : groupMode(group) === 'direct' && (group.enabledCount ?? 0) > 0
}

/** 抽库只看顶层结构与状态。抽模块仍要求能继续生成素材。 */
export function materialHierarchyNodeAvailable(group, target) {
  if (target === 'category') return group?.nodeKind === 'category' && activeGroup(group)
  if (target === 'library') return Boolean(group && group.parentGroupId == null && isMaterialGroupUsable(group))
  return materialHierarchyAvailable(group)
}

/** 目录筛选负责分类和库形式，抽样资格由对应阶段决定。 */
export function materialHierarchyLibraries(groups, categoryIds, mode = 'modules') {
  const byId = new Map(groups.map((group) => [group.id, group]))
  return groups.filter((group) => group.parentGroupId == null && isMaterialGroupUsable(group, byId)
    && (mode === 'all' || groupMode(group) === mode)
    && (categoryIds === null ? group.categoryId == null : group.categoryId != null && categoryIds.has(group.categoryId)))
}

export function materialHierarchyModules(groups, parentId) {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const parent = byId.get(parentId)
  if (!isMaterialGroupContainer(parent) || !isMaterialGroupUsable(parent, byId)) return []
  return groups.filter((group) => group.parentGroupId === parentId && isMaterialGroupUsable(group, byId))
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
  const byId = new Map(groups.map((group) => [group.id, group]))
  if (source.kind === 'selection') {
    const selected = new Set(source.groupIds)
    for (const id of selected) {
      const group = byId.get(id)
      const correctLevel = target === 'library' ? group?.parentGroupId == null : group?.parentGroupId != null
      if (!correctLevel || !isMaterialGroupUsable(group, byId) || !materialHierarchyNodeAvailable(group, target)) {
        throw new Error('已选节点中包含层级不匹配或不可用的素材库，请重新选择')
      }
    }
    return groups.filter((group) => selected.has(group.id))
  }
  if (source.kind === 'library') {
    const parent = byId.get(source.groupId)
    if (!isMaterialGroupContainer(parent) || !isMaterialGroupUsable(parent, byId)) throw new Error('父素材库不可用或不是模块式素材库')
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

/** 只聚合有效的一层模块；根库仍保留直接素材数，聚合数使用独立字段避免分类统计重复。 */
export function projectMaterialGroupHierarchy(groups) {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const modules = new Map()
  for (const group of groups) {
    if (group.parentGroupId == null || !isMaterialGroupUsable(group, byId)) continue
    const children = modules.get(group.parentGroupId) ?? []
    children.push(group); modules.set(group.parentGroupId, children)
  }
  return groups.map((group) => {
    const parent = byId.get(group.parentGroupId)
    const children = modules.get(group.id) ?? []
    const modular = isMaterialGroupContainer(group)
    return { ...group, categoryId: parent ? parent.categoryId : group.categoryId,
      moduleCount: children.length,
      availableModuleCount: children.filter(materialHierarchyAvailable).length,
      aggregateItemCount: modular ? children.reduce((sum, child) => sum + (child.itemCount ?? 0), 0) : (group.itemCount ?? 0),
      aggregateEnabledCount: modular ? children.reduce((sum, child) => sum + (child.enabledCount ?? 0), 0) : (group.enabledCount ?? 0),
    }
  })
}