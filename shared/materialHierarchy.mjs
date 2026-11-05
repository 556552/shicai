const groupMode = (group) => group?.contentMode ?? 'direct'
const activeGroup = (group) => Boolean(group && Number.isSafeInteger(group.id) && group.id > 0 && !group.archived && !group.deletedAt)

/** 形式只描述固定两级：根容器下可放直接承载素材的模块，不扩展为任意深树。 */
export function isMaterialGroupContainer(group) {
  return Boolean(group && group.parentGroupId == null && groupMode(group) === 'modules')
}

export function isMaterialGroupUsable(group, byId) {
  if (!activeGroup(group) || !['direct', 'modules'].includes(groupMode(group))) return false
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