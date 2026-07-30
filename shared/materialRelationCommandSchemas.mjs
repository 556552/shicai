import {
  booleanValue,
  boundedInteger,
  emptyPayload,
  limitedSearchText,
  nullablePositiveInteger,
  optionalClientRequestId,
  optionalString,
  plainObject,
  positiveInteger,
  requiredString,
} from './commandSchemaUtils.mjs'

function relationTypeKey(value) {
  const key = requiredString(value, '关系类型标识', 64)
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(key)) throw new Error('关系类型标识只能使用小写字母、数字、下划线和连字符')
  return key
}

function optionalRevision(value) {
  return value === undefined || value === null || value === ''
    ? undefined
    : positiveInteger(value, '关系版本')
}

function validateListRelationTypes(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    includeDisabled: booleanValue(source.includeDisabled, '包含停用类型', false),
  }
}

function validateSaveRelationType(payload) {
  const source = plainObject(payload)
  const color = optionalString(source.color, '关系颜色', 20) ?? ''
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('关系颜色必须是六位十六进制颜色')
  return {
    ...source,
    key: relationTypeKey(source.key),
    forwardName: requiredString(source.forwardName, '正向名称', 80),
    reverseName: requiredString(source.reverseName, '反向名称', 80),
    symmetric: booleanValue(source.symmetric, '对称关系', false),
    color,
    enabled: booleanValue(source.enabled, '启用状态', true),
    sortOrder: boundedInteger(source.sortOrder, '排序', 0, 100_000, 0),
  }
}

function validateDeleteRelationType(payload) {
  const source = plainObject(payload)
  return { ...source, key: relationTypeKey(source.key) }
}

function validateLoadRelations(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    itemId: positiveInteger(source.itemId, '素材 ID'),
    limit: boundedInteger(source.limit, '关系数量', 1, 1000, 300),
  }
}

function validateSearchTargets(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    itemId: positiveInteger(source.itemId, '当前素材 ID'),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    searchTerm: limitedSearchText(source.searchTerm, '素材搜索'),
    limit: boundedInteger(source.limit, '候选素材数量', 1, 100, 30),
  }
}

function validateSaveRelation(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    id: nullablePositiveInteger(source.id, '关系 ID'),
    sourceItemId: positiveInteger(source.sourceItemId, '来源素材 ID'),
    targetItemId: positiveInteger(source.targetItemId, '目标素材 ID'),
    typeKey: relationTypeKey(source.typeKey),
    context: optionalString(source.context, '关系说明', 1000) ?? '',
    expectedRevision: optionalRevision(source.expectedRevision),
    requestId: optionalClientRequestId(source.requestId),
  }
}

function validateDeleteRelation(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    id: positiveInteger(source.id, '关系 ID'),
    expectedRevision: optionalRevision(source.expectedRevision),
  }
}

function validateLoadGraph(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    itemId: positiveInteger(source.itemId, '素材 ID'),
    depth: boundedInteger(source.depth, '图谱深度', 1, 3, 2),
    limit: boundedInteger(source.limit, '图谱节点数量', 10, 1000, 160),
  }
}

function validateFindPath(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    sourceItemId: positiveInteger(source.sourceItemId, '起点素材 ID'),
    targetItemId: positiveInteger(source.targetItemId, '终点素材 ID'),
    maxDepth: boundedInteger(source.maxDepth, '最大路径深度', 1, 8, 6),
  }
}

export const MATERIAL_RELATION_COMMAND_PAYLOAD_SCHEMAS = {
  delete_material_relation: validateDeleteRelation,
  delete_material_relation_type: validateDeleteRelationType,
  find_material_relation_path: validateFindPath,
  graph_projection_status: emptyPayload,
  list_material_relation_types: validateListRelationTypes,
  load_material_graph: validateLoadGraph,
  load_material_relations: validateLoadRelations,
  rebuild_graph_projection: emptyPayload,
  save_material_relation: validateSaveRelation,
  save_material_relation_type: validateSaveRelationType,
  search_material_relation_targets: validateSearchTargets,
}
