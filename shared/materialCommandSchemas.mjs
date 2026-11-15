import {
  MAX_ARRAY_LENGTH,
  allowedValue,
  booleanValue,
  boundedInteger,
  normalizedWeightValue,
  nullablePositiveInteger,
  objectOrEmpty,
  optionalBoolean,
  optionalClientRequestId,
  optionalString,
  plainObject,
  positiveInteger,
  positiveIntegerArray,
  requiredString,
  stringArray,
  validateIdPayload,
  validateOfflineMutationMetadata,
} from './commandSchemaUtils.mjs'
import { normalizeMaterialGroupDescription } from './materialGroupDescription.mjs'

function validateCreateGroup(payload) {
  const source = plainObject(payload)
  return { ...source, requestId: optionalClientRequestId(source.requestId), name: requiredString(source.name, '素材库名称', 80), description: normalizeMaterialGroupDescription(source.description), categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID'), parentGroupId: nullablePositiveInteger(source.parentGroupId, '父素材库 ID'), contentMode: allowedValue(source.contentMode, new Set(['direct', 'modules', 'mixed']), '素材库形式', 'direct') }
}

function validateSetGroupContentMode(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return { ...source, requestId: optionalClientRequestId(source.requestId),
    contentMode: allowedValue(source.contentMode, new Set(['direct', 'modules', 'mixed']), '素材库形式'),
    ...(source.expectedContentMode === undefined ? {} : { expectedContentMode: allowedValue(source.expectedContentMode, new Set(['direct', 'modules', 'mixed']), '原素材库形式') }) }
}

function validateMoveMaterialGroup(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  if (!Object.hasOwn(source, 'parentGroupId')) throw new Error('请明确选择目标父库，移出模块时使用空父库')
  return { ...source, requestId: optionalClientRequestId(source.requestId), parentGroupId: nullablePositiveInteger(source.parentGroupId, '父素材库 ID'), ...(Object.hasOwn(source, 'categoryId') ? { categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID') } : {}) }
}

function validateAssignGroupsToCategory(payload) {
  const source = plainObject(payload)
  return { ...source, groupIds: positiveIntegerArray(source.groupIds, '素材库列表', 500, 1), categoryId: nullablePositiveInteger(source.categoryId, '素材库大类 ID') }
}

function validateCopyGroup(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return { ...source, requestId: optionalClientRequestId(source.requestId), name: optionalString(source.name, '素材库名称', 80) }
}

function validateRenameGroup(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return { ...source, name: requiredString(source.name, '素材库名称', 80), description: normalizeMaterialGroupDescription(source.description) }
}

function validateArchiveGroup(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return { ...source, archived: booleanValue(source.archived, '归档状态', true) }
}

function validateArchivedMaterialGroups(payload) {
  const source = objectOrEmpty(payload, '归档查询')
  return { search: optionalString(source.search, '搜索内容', 200) ?? '', beforeId: nullablePositiveInteger(source.beforeId, '分页位置'), limit: boundedInteger(source.limit, '每页数量', 1, 100, 30) }
}

function validateAddItems(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '素材库 ID'),
    rawText: requiredString(source.rawText, '素材内容'),
    autoDeduplicate: booleanValue(source.autoDeduplicate, '自动去重', true),
    requestId: optionalClientRequestId(source.requestId),
  }
}

function validateUpdateItemMeta(payload) {
  const source = validateIdPayload(payload, 'id', '素材 ID')
  return {
    ...source,
    ...(Object.hasOwn(source, 'note') ? { note: optionalString(source.note, '素材备注', 2000) } : {}),
    ...(Object.hasOwn(source, 'favorite') ? { favorite: optionalBoolean(source.favorite, '收藏状态') } : {}),
    ...(Object.hasOwn(source, 'pinned') ? { pinned: optionalBoolean(source.pinned, '置顶状态') } : {}),
    ...validateOfflineMutationMetadata(source),
  }
}

function validateBatchItems(payload) {
  const source = plainObject(payload)
  return { ...source, ids: positiveIntegerArray(source.ids, '素材列表', MAX_ARRAY_LENGTH, 1), groupId: nullablePositiveInteger(source.groupId, '素材库 ID') }
}

function validateBatchUpdateItems(payload) {
  const source = validateBatchItems(payload)
  return { ...source, enabled: booleanValue(source.enabled, '启用状态', true) }
}

function validateBatchReplaceItems(payload) {
  const source = validateBatchItems(payload)
  const replaceText = source.replaceText === undefined || source.replaceText === null ? '' : `${source.replaceText}`
  if (replaceText.length > 2000) throw new Error('替换内容过长')
  return { ...source, findText: requiredString(source.findText, '查找内容', 2000), replaceText }
}

function validateBatchUpdateItemWeights(payload) {
  const source = validateBatchItems(payload)
  return { ...source, weight: normalizedWeightValue(source.weight) }
}

function validateMoveItems(payload) {
  const source = validateBatchItems(payload)
  return { ...source, targetGroupId: positiveInteger(source.targetGroupId, '目标素材库 ID') }
}

function validateMoveItemsToNewGroup(payload) {
  const source = validateBatchItems(payload)
  return { ...source, name: requiredString(source.name, '素材库名称', 80) }
}

function validateMergeGroups(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    sourceGroupIds: positiveIntegerArray(source.sourceGroupIds, '来源素材库列表', 200, 1),
    targetGroupId: positiveInteger(source.targetGroupId, '目标素材库 ID'),
    archiveSources: booleanValue(source.archiveSources, '归档来源素材库', true),
  }
}

function validateSaveGroupDisplayConfig(payload) {
  const source = validateIdPayload(payload, 'id', '素材库 ID')
  return { ...source, displayConfig: objectOrEmpty(source.displayConfig, '展示配置') }
}

function validateGroupIdsPayload(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupIds: stringArray(source.groupIds, '素材库列表', 500).map((item) => positiveInteger(item, '素材库 ID')).filter(Boolean),
    includeDisabled: booleanValue(source.includeDisabled, '包含停用素材', false),
    paged: booleanValue(source.paged, '分页读取', false),
    cursor: optionalString(source.cursor, '分页游标', 16000),
  }
}

export const MATERIAL_COMMAND_PAYLOAD_SCHEMAS = {
  add_items: validateAddItems,
  archive_group: validateArchiveGroup,
  assign_groups_to_category: validateAssignGroupsToCategory,
  batch_delete_items: validateBatchItems,
  batch_replace_items: validateBatchReplaceItems,
  batch_update_item_weights: validateBatchUpdateItemWeights,
  batch_update_items: validateBatchUpdateItems,
  copy_group: validateCopyGroup,
  clear_group_items: (payload) => validateIdPayload(payload, 'groupId', '素材库 ID'),
  create_group: validateCreateGroup,
  delete_group: (payload) => validateIdPayload(payload, 'id', '素材库 ID'),
  delete_item: (payload) => validateIdPayload(payload, 'id', '素材 ID'),
  get_material_detail: (payload) => validateIdPayload(payload, 'id', '素材 ID'),
  load_items_for_groups: validateGroupIdsPayload,
  load_archived_material_groups: validateArchivedMaterialGroups,
  merge_groups: validateMergeGroups,
  move_items: validateMoveItems,
  move_material_group: validateMoveMaterialGroup,
  move_items_to_new_group: validateMoveItemsToNewGroup,
  rename_group: validateRenameGroup,
  set_group_content_mode: validateSetGroupContentMode,
  save_group_display_config: validateSaveGroupDisplayConfig,
  update_item_meta: validateUpdateItemMeta,
}