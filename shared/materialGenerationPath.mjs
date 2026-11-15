import { createMaterialGroupIndex } from './materialHierarchy.mjs'

/** V2 保存完整父链；旧两级路径继续由旧规则校验，不推断或扩大旧范围。 */
export function materialGenerationPathIds(path) {
  return path?.version === 2 && Array.isArray(path.steps)
    ? path.steps.map((step) => step?.groupId)
    : path ? [path.libraryId, ...(path.moduleId == null ? [] : [path.moduleId])] : []
}

export function isMaterialGenerationPathUsable(path, groups, groupId) {
  if (!path) return true
  if (path.version != null && path.version !== 2) return false
  if (path.version === 2 && (!Array.isArray(path.steps) || !path.steps.length || path.steps.some((step) => !Number.isSafeInteger(step?.groupId)))) return false
  const index = createMaterialGroupIndex(groups)
  const ids = materialGenerationPathIds(path)
  if (!ids.length || new Set(ids).size !== ids.length || !index.isUsable(ids.at(-1))) return false
  if (groupId !== undefined && ids.at(-1) !== groupId) return false
  if (path.version === 2) {
    if (path.libraryId !== ids[0] || path.moduleId != null && path.moduleId !== ids.at(-1)) return false
    return path.steps.every((step, position) => {
      const group = index.byId.get(step.groupId)
      return group && (group.parentGroupId ?? null) === step.parentGroupId
        && step.parentGroupId === (position ? ids[position - 1] : null)
    })
  }
  return index.byId.get(path.libraryId)?.parentGroupId == null
    && (path.moduleId == null || index.byId.get(path.moduleId)?.parentGroupId === path.libraryId)
}