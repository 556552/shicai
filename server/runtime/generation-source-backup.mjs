// 生成来源中的数据库主键不能直接写入备份，统一转换为稳定的 backupId。
export function backupGenerationSourceScope(scope, categoryBackupIdById, groupBackupIdById, smartViewBackupIdById = new Map(), itemBackupIdById = new Map()) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return null
  const options = backupSourceOptions(scope, categoryBackupIdById, groupBackupIdById, itemBackupIdById)
  if (scope.kind === 'category') {
    if (scope.categoryId === null || scope.categoryId === undefined) {
      return { ...options, kind: 'category', categoryBackupId: null }
    }
    const categoryBackupId = categoryBackupIdById.get(Number(scope.categoryId))
    return categoryBackupId ? { ...options, kind: 'category', categoryBackupId } : null
  }
  if (scope.kind === 'group') {
    const groupBackupId = groupBackupIdById.get(Number(scope.groupId))
    if (!groupBackupId) return null
    const categoryBackupId = scope.categoryId === null || scope.categoryId === undefined
      ? null
      : categoryBackupIdById.get(Number(scope.categoryId)) ?? null
    return { ...options, kind: 'group', categoryBackupId, groupBackupId }
  }
  if (scope.kind === 'custom') {
    return {
      ...options, kind: 'custom',
      groupBackupIds: [...new Set((Array.isArray(scope.groupIds) ? scope.groupIds : [])
        .map((groupId) => groupBackupIdById.get(Number(groupId)))
        .filter(Boolean))],
    }
  }
  if (scope.kind === 'smartView') {
    const smartViewBackupId = smartViewBackupIdById.get(Number(scope.smartViewId))
    return smartViewBackupId ? { ...options, kind: 'smartView', smartViewBackupId } : null
  }
  return null
}

export function restoreGenerationSourceScope(scope, categoryKeyToId, groupKeyToId, smartViewKeyToId = new Map(), itemKeyToId = new Map()) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return null
  const categoryKey = scope.categoryBackupId ?? (
    scope.categoryId === null || scope.categoryId === undefined ? null : `category-${scope.categoryId}`
  )
  const categoryId = categoryKey === null ? null : categoryKeyToId.get(`${categoryKey}`.trim()) ?? null
  const options = restoreSourceOptions(scope, categoryKeyToId, groupKeyToId, itemKeyToId)
  if (scope.kind === 'category') {
    return categoryKey === null || categoryId ? { ...options, kind: 'category', categoryId } : null
  }
  if (scope.kind === 'group') {
    const groupKey = scope.groupBackupId ?? (
      scope.groupId === null || scope.groupId === undefined ? null : `group-${scope.groupId}`
    )
    const groupId = groupKey === null ? null : groupKeyToId.get(`${groupKey}`.trim()) ?? null
    return groupId ? { ...options, kind: 'group', categoryId, groupId } : null
  }
  if (scope.kind === 'custom') {
    const groupKeys = Array.isArray(scope.groupBackupIds)
      ? scope.groupBackupIds
      : (Array.isArray(scope.groupIds) ? scope.groupIds.map((groupId) => `group-${groupId}`) : [])
    return {
      ...options, kind: 'custom',
      groupIds: [...new Set(groupKeys
        .map((groupKey) => groupKeyToId.get(`${groupKey}`.trim()))
        .filter(Boolean))],
    }
  }
  if (scope.kind === 'smartView') {
    const smartViewKey = `${scope.smartViewBackupId ?? ''}`.trim()
    const smartViewId = smartViewKeyToId.get(smartViewKey)
    return smartViewId ? { ...options, kind: 'smartView', smartViewId } : null
  }
  return null
}


function commonSourceOptions(scope) {
  return Object.fromEntries(['includeDescendants', 'includeModules']
    .filter((key) => typeof scope[key] === 'boolean').map((key) => [key, scope[key]]))
}

function mapSelectionPath(path, mapCategory, mapGroup, backup) {
  if (!path || typeof path !== 'object' || Array.isArray(path)) return undefined
  const result = { ...path }
  const suffix = backup ? 'BackupId' : 'Id'
  const otherSuffix = backup ? 'Id' : 'BackupId'
  for (const key of ['category', 'libraryCategory']) {
    if (key === 'libraryCategory' && !Object.hasOwn(path, `${key}Id`) && !Object.hasOwn(path, `${key}BackupId`)) continue
    const category = backup ? mapCategory(path[`${key}Id`])
      : mapCategory(path[`${key}BackupId`] ?? (path[`${key}Id`] == null ? null : `category-${path[`${key}Id`]}`))
    result[`${key}${suffix}`] = category ?? null
    delete result[`${key}${otherSuffix}`]
  }
  for (const key of ['library', 'module']) {
    const value = backup ? path[`${key}Id`] : path[`${key}BackupId`] ?? (path[`${key}Id`] == null ? null : `group-${path[`${key}Id`]}`)
    if (value != null) result[`${key}${suffix}`] = mapGroup(value) ?? null
    delete result[`${key}${otherSuffix}`]
    for (const list of ['Candidate', 'Drawn']) {
      const from = `${key}${list}${backup ? 'Ids' : 'BackupIds'}`
      const old = `${key}${list}Ids`
      const values = Array.isArray(path[from]) ? path[from] : !backup && Array.isArray(path[old]) ? path[old].map((id) => `group-${id}`) : null
      if (values) {
        const mapped = values.map(mapGroup).filter(Boolean)
        result[`${key}${list}${backup ? 'BackupIds' : 'Ids'}`] = list === 'Drawn' ? mapped : [...new Set(mapped)]
      }
      delete result[`${key}${list}${backup ? 'Ids' : 'BackupIds'}`]
    }
  }
  return result
}

function backupSourceOptions(scope, categories, groups, items) {
  const options = commonSourceOptions(scope)
  if (scope.itemSelection?.mode === 'selected') options.itemSelection = {
    mode: 'selected', itemBackupIds: [...new Set((scope.itemSelection.itemIds ?? []).map((id) => items.get(Number(id))).filter(Boolean))],
  }
  else if (scope.itemSelection?.mode === 'all') options.itemSelection = { mode: 'all' }
  const path = mapSelectionPath(scope.selectionPath, (id) => id == null ? null : categories.get(Number(id)), (id) => groups.get(Number(id)), true)
  if (path) options.selectionPath = path
  return options
}

function restoreSourceOptions(scope, categories, groups, items) {
  const options = commonSourceOptions(scope)
  if (scope.itemSelection?.mode === 'selected') {
    const values = Array.isArray(scope.itemSelection.itemBackupIds) ? scope.itemSelection.itemBackupIds
      : (scope.itemSelection.itemIds ?? []).map((id) => `item-${id}`)
    options.itemSelection = { mode: 'selected', itemIds: [...new Set(values.map((key) => items.get(`${key}`)).filter(Boolean))] }
  } else if (scope.itemSelection?.mode === 'all') options.itemSelection = { mode: 'all' }
  const path = mapSelectionPath(scope.selectionPath, (key) => key == null ? null : categories.get(`${key}`), (key) => groups.get(`${key}`), false)
  if (path) options.selectionPath = path
  return options
}


export function backupGenerationRuleSnapshot(snapshot, { categoryBackupIdById, groupBackupIdById, smartViewBackupIdById, itemIdToBackupId }) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return snapshot
  const next = { ...snapshot }
  if (snapshot.sourceScope) next.sourceScope = backupGenerationSourceScope(snapshot.sourceScope,
    categoryBackupIdById ?? new Map(), groupBackupIdById ?? new Map(), smartViewBackupIdById ?? new Map(), itemIdToBackupId)
  if (snapshot.sourceMeta?.source === 'material-detail-sections') {
    next.sourceMeta = { ...snapshot.sourceMeta, materialBackupId: itemIdToBackupId.get(Number(snapshot.sourceMeta.materialId)) ?? null }
    delete next.sourceMeta.materialId
  }
  return next
}
