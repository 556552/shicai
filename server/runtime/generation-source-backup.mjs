// 生成来源中的数据库主键不能直接写入备份，统一转换为稳定的 backupId。
export function backupGenerationSourceScope(scope, categoryBackupIdById, groupBackupIdById, smartViewBackupIdById = new Map(), itemBackupIdById = new Map()) {
  return mapGenerationSourceScope(scope, { category: categoryBackupIdById, group: groupBackupIdById, smartView: smartViewBackupIdById, item: itemBackupIdById }, true)
}

export function restoreGenerationSourceScope(scope, categoryKeyToId, groupKeyToId, smartViewKeyToId = new Map(), itemKeyToId = new Map()) {
  return mapGenerationSourceScope(scope, { category: categoryKeyToId, group: groupKeyToId, smartView: smartViewKeyToId, item: itemKeyToId }, false)
}

/** 两个方向共用缺失检测；任一显式引用丢失，整份来源保持空选择，不能缩池后继续抽取。 */
function mapGenerationSourceScope(scope, maps, backup) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return null
  let missing = false
  const suffix = backup ? 'BackupId' : 'Id'
  const arraySuffix = backup ? 'BackupIds' : 'Ids'
  const mapReference = (kind, value, nullable = false) => {
    if (value == null) {
      if (!nullable) missing = true
      return null
    }
    const mapped = maps[kind]?.get(backup ? Number(value) : `${value}`.trim())
    if (mapped == null) missing = true
    return mapped ?? null
  }
  const reference = (record, key, kind) => {
    if (backup) return record[`${key}Id`]
    if (Object.hasOwn(record, `${key}BackupId`)) return record[`${key}BackupId`]
    return record[`${key}Id`] == null ? null : `${kind === 'smartView' ? 'smart-view' : kind}-${record[`${key}Id`]}`
  }
  const references = (record, key, kind) => {
    if (backup) return record[`${key}Ids`] ?? []
    if (Object.hasOwn(record, `${key}BackupIds`)) return record[`${key}BackupIds`]
    const values = record[`${key}Ids`] ?? []
    return Array.isArray(values) ? values.map((id) => `${kind}-${id}`) : values
  }
  const mapReferences = (kind, values, ordered = false) => {
    if (!Array.isArray(values)) { missing = true; return [] }
    const mapped = values.map((value) => mapReference(kind, value)).filter((value) => value != null)
    return ordered ? mapped : [...new Set(mapped)]
  }
  const options = Object.fromEntries(['includeDescendants', 'includeModules']
    .filter((key) => typeof scope[key] === 'boolean').map((key) => [key, scope[key]]))
  if (scope.version === 2) { options.version = 2; options.contentScope = scope.contentScope === 'subtree' ? 'subtree' : 'self' }
  if (scope.itemSelection?.mode === 'selected') options.itemSelection = {
    mode: 'selected', [`item${arraySuffix}`]: mapReferences('item', references(scope.itemSelection, 'item', 'item')),
  }
  else if (scope.itemSelection?.mode === 'all') options.itemSelection = { mode: 'all' }
  if (scope.selectionPath != null) {
    const path = scope.selectionPath
    if (!path || typeof path !== 'object' || Array.isArray(path)) missing = true
    else {
      const next = { ...path }
      for (const key of ['category', 'libraryCategory']) {
        if (key === 'libraryCategory' && !Object.hasOwn(path, `${key}Id`) && !Object.hasOwn(path, `${key}BackupId`)) continue
        next[`${key}${suffix}`] = mapReference('category', reference(path, key, 'category'), true)
        delete next[`${key}${backup ? 'Id' : 'BackupId'}`]
      }
      for (const key of ['library', 'module']) {
        if (key === 'library' || Object.hasOwn(path, `${key}Id`) || Object.hasOwn(path, `${key}BackupId`)) {
          next[`${key}${suffix}`] = mapReference('group', reference(path, key, 'group'))
        }
        delete next[`${key}${backup ? 'Id' : 'BackupId'}`]
        for (const list of ['Candidate', 'Drawn']) {
          const field = `${key}${list}`
          if (Object.hasOwn(path, `${field}Ids`) || Object.hasOwn(path, `${field}BackupIds`)) {
            next[`${field}${arraySuffix}`] = mapReferences('group', references(path, field, 'group'), list === 'Drawn')
          }
          delete next[`${field}${backup ? 'Ids' : 'BackupIds'}`]
        }
      }
      if (path.version === 2) {
        if (!Array.isArray(path.steps) || !path.steps.length) missing = true
        else next.steps = path.steps.map((step) => {
          const mapped = { ...step }
          for (const key of ['group', 'parentGroup']) {
            mapped[`${key}${suffix}`] = mapReference('group', reference(step, key, 'group'), key === 'parentGroup')
            delete mapped[`${key}${backup ? 'Id' : 'BackupId'}`]
          }
          for (const key of ['candidate', 'drawn']) {
            if (Object.hasOwn(step, `${key}Ids`) || Object.hasOwn(step, `${key}BackupIds`)) mapped[`${key}${arraySuffix}`] = mapReferences('group', references(step, key, 'group'), key === 'drawn')
            delete mapped[`${key}${backup ? 'Ids' : 'BackupIds'}`]
          }
          return mapped
        })
      }
      options.selectionPath = next
    }
  }
  // 主引用全部失效时仍返回显式空来源；null 会被旧调用方解释成默认库。
  let mapped = { ...options, kind: 'custom', [`group${arraySuffix}`]: [] }
  if (scope.kind === 'category') {
    const original = reference(scope, 'category', 'category')
    const category = mapReference('category', original, true)
    if (original == null || category != null) mapped = { ...options, kind: 'category', [`category${suffix}`]: category }
  } else if (scope.kind === 'group') {
    const group = mapReference('group', reference(scope, 'group', 'group'))
    const category = mapReference('category', reference(scope, 'category', 'category'), true)
    if (group != null) mapped = { ...options, kind: 'group', [`category${suffix}`]: category, [`group${suffix}`]: group }
  } else if (scope.kind === 'custom') {
    mapped = { ...options, kind: 'custom', [`group${arraySuffix}`]: mapReferences('group', references(scope, 'group', 'group')) }
  } else if (scope.kind === 'smartView') {
    const smartView = mapReference('smartView', reference(scope, 'smartView', 'smartView'))
    if (smartView != null) mapped = { ...options, kind: 'smartView', [`smartView${suffix}`]: smartView }
  } else missing = true
  if (missing) mapped.itemSelection = { mode: 'selected', [`item${arraySuffix}`]: [] }
  return mapped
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
