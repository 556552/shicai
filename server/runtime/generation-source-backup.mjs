// 生成来源中的数据库主键不能直接写入备份，统一转换为稳定的 backupId。
export function backupGenerationSourceScope(scope, categoryBackupIdById, groupBackupIdById, smartViewBackupIdById = new Map()) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return null
  if (scope.kind === 'category') {
    if (scope.categoryId === null || scope.categoryId === undefined) {
      return { kind: 'category', categoryBackupId: null }
    }
    const categoryBackupId = categoryBackupIdById.get(Number(scope.categoryId))
    return categoryBackupId ? { kind: 'category', categoryBackupId } : null
  }
  if (scope.kind === 'group') {
    const groupBackupId = groupBackupIdById.get(Number(scope.groupId))
    if (!groupBackupId) return null
    const categoryBackupId = scope.categoryId === null || scope.categoryId === undefined
      ? null
      : categoryBackupIdById.get(Number(scope.categoryId)) ?? null
    return { kind: 'group', categoryBackupId, groupBackupId }
  }
  if (scope.kind === 'custom') {
    return {
      kind: 'custom',
      groupBackupIds: [...new Set((Array.isArray(scope.groupIds) ? scope.groupIds : [])
        .map((groupId) => groupBackupIdById.get(Number(groupId)))
        .filter(Boolean))],
    }
  }
  if (scope.kind === 'smartView') {
    const smartViewBackupId = smartViewBackupIdById.get(Number(scope.smartViewId))
    return smartViewBackupId ? { kind: 'smartView', smartViewBackupId } : null
  }
  return null
}

export function restoreGenerationSourceScope(scope, categoryKeyToId, groupKeyToId, smartViewKeyToId = new Map()) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return null
  const categoryKey = scope.categoryBackupId ?? (
    scope.categoryId === null || scope.categoryId === undefined ? null : `category-${scope.categoryId}`
  )
  const categoryId = categoryKey === null ? null : categoryKeyToId.get(`${categoryKey}`.trim()) ?? null
  if (scope.kind === 'category') {
    return categoryKey === null || categoryId ? { kind: 'category', categoryId } : null
  }
  if (scope.kind === 'group') {
    const groupKey = scope.groupBackupId ?? (
      scope.groupId === null || scope.groupId === undefined ? null : `group-${scope.groupId}`
    )
    const groupId = groupKey === null ? null : groupKeyToId.get(`${groupKey}`.trim()) ?? null
    return groupId ? { kind: 'group', categoryId, groupId } : null
  }
  if (scope.kind === 'custom') {
    const groupKeys = Array.isArray(scope.groupBackupIds)
      ? scope.groupBackupIds
      : (Array.isArray(scope.groupIds) ? scope.groupIds.map((groupId) => `group-${groupId}`) : [])
    return {
      kind: 'custom',
      groupIds: [...new Set(groupKeys
        .map((groupKey) => groupKeyToId.get(`${groupKey}`.trim()))
        .filter(Boolean))],
    }
  }
  if (scope.kind === 'smartView') {
    const smartViewKey = `${scope.smartViewBackupId ?? ''}`.trim()
    const smartViewId = smartViewKeyToId.get(smartViewKey)
    return smartViewId ? { kind: 'smartView', smartViewId } : null
  }
  return null
}
