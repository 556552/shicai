import {
  allowedValue,
  booleanValue,
  boundedInteger,
  limitedSearchText,
  nullablePositiveInteger,
  optionalString,
  plainObject,
  positiveInteger,
  requiredString,
  validateIdPayload,
} from './commandSchemaUtils.mjs'

const OBJECT_VERSION_TARGET_TYPES = new Set([
  'all',
  'material_item',
  'material_group',
  'quote_item',
  'auto_tag_rule',
  'display_config',
  'config_template',
  'automation_task',
])

function validateMaterialVersions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    targetType: requiredString(source.targetType ?? 'material_item', '版本目标类型', 40),
    targetId: positiveInteger(source.targetId, '版本目标 ID'),
    limit: boundedInteger(source.limit, '版本数量', 1, 80, 30),
  }
}

function validateObjectVersions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    versionId: nullablePositiveInteger(source.versionId, '版本记录 ID'),
    includeChanges: booleanValue(source.includeChanges, '包含版本差异', true),
    targetType: allowedValue(source.targetType, OBJECT_VERSION_TARGET_TYPES, '版本目标类型', 'all'),
    targetKey: optionalString(source.targetKey, '版本目标键', 160) ?? '',
    searchTerm: limitedSearchText(source.searchTerm),
    limit: boundedInteger(source.limit, '版本数量', 1, 300, 160),
  }
}

function validateRestoreObjectVersion(payload) {
  const source = validateIdPayload(payload, 'versionId', '版本记录 ID')
  return { ...source, groupId: nullablePositiveInteger(source.groupId, '素材库 ID') }
}

function validateRestoreMaterialVersion(payload) {
  const source = validateIdPayload(payload, 'versionId', '版本记录 ID')
  return { ...source, targetId: positiveInteger(source.targetId, '素材 ID'), groupId: nullablePositiveInteger(source.groupId, '素材库 ID') }
}

function validateRecycleMutation(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    targetType: requiredString(source.targetType, '回收站目标类型', 80),
    targetId: positiveInteger(source.targetId, '回收站目标 ID'),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateUndoOperation(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    operationId: positiveInteger(source.operationId, '操作记录 ID'),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateOperationJournal(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    limit: boundedInteger(source.limit, '操作日志数量', 1, 500, 100),
    action: optionalString(source.action, '操作类型', 80),
    actor: optionalString(source.actor, '操作人', 120),
    actorQuery: optionalString(source.actorQuery, '操作人', 120),
    targetType: optionalString(source.targetType, '目标类型', 80),
    status: optionalString(source.status, '操作状态', 40),
    reversible: typeof source.reversible === 'boolean' ? source.reversible : undefined,
    searchTerm: limitedSearchText(source.searchTerm, '操作日志搜索'),
    from: optionalString(source.from, '开始时间', 40),
    to: optionalString(source.to, '结束时间', 40),
  }
}

function validateRecycleList(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    limit: boundedInteger(source.limit, '回收站数量', 1, 500, 80),
    paged: booleanValue(source.paged, '分页读取', false),
    targetType: allowedValue(source.targetType, new Set(['all', 'material_group', 'material_item', 'quote_group', 'quote_item', 'history', 'background_asset']), '回收站类型', 'all'),
    searchTerm: limitedSearchText(source.searchTerm, '回收站搜索'),
    cursor: optionalString(source.cursor, '回收站分页位置', 2000),
  }
}

export const VERSION_OPERATION_COMMAND_PAYLOAD_SCHEMAS = {
  load_material_versions: validateMaterialVersions,
  load_object_versions: validateObjectVersions,
  load_operation_journal: validateOperationJournal,
  load_recycle_bin: validateRecycleList,
  restore_material_version: validateRestoreMaterialVersion,
  restore_object_version: validateRestoreObjectVersion,
  restore_recycle_entry: validateRecycleMutation,
  undo_operation: validateUndoOperation,
}
