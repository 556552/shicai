import {
  allowedValue,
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
  stringArray,
} from './commandSchemaUtils.mjs'

const LEARNING_ROLES = new Set(['none', 'path', 'contradiction'])
const LEARNING_STRATEGIES = new Set(['path', 'contradiction'])

function optionalTypeKeys(value) {
  return stringArray(value ?? [], '关系类型', 40).map((key) => relationTypeKey(key))
}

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
    learningRole: allowedValue(source.learningRole, LEARNING_ROLES, '学习角色', 'none'),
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

function validateRelationSuggestions(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    itemId: positiveInteger(source.itemId, '当前素材 ID'),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    limit: boundedInteger(source.limit, '建议数量', 1, 30, 12),
  }
}

function validateRelationHealth(payload) {
  const source = plainObject(payload)
  const kind = allowedValue(source.kind, new Set(['isolated', 'missing_prerequisite']), '检查项目', 'isolated')
  const typeKey = source.typeKey === undefined || source.typeKey === null || source.typeKey === ''
    ? null : relationTypeKey(source.typeKey)
  if (kind === 'missing_prerequisite' && !typeKey) throw new Error('前置检查需要选择关系类型')
  return {
    ...source,
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    kind,
    typeKey,
    direction: allowedValue(source.direction, new Set(['outgoing', 'incoming']), '前置关系方向', 'outgoing'),
    afterId: boundedInteger(source.afterId, '分页游标', 0, Number.MAX_SAFE_INTEGER, 0),
    limit: boundedInteger(source.limit, '检查数量', 1, 100, 30),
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
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
    typeKeys: optionalTypeKeys(source.typeKeys),
  }
}

function validateRelationSummary(payload) {
  const source = plainObject(payload)
  return { ...source, itemId: positiveInteger(source.itemId, '素材 ID') }
}

function validateLearningPlan(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    itemId: positiveInteger(source.itemId, '素材 ID'),
    strategy: allowedValue(source.strategy, LEARNING_STRATEGIES, '学习策略', 'path'),
  }
}

function validateGroupGraph(payload) {
  const source = plainObject(payload)
  const rootItemId = nullablePositiveInteger(source.rootItemId ?? source.itemId, '起点素材 ID')
  const groupId = nullablePositiveInteger(source.groupId, '素材库 ID')
  if (!rootItemId && !groupId) throw new Error('请选择素材或素材库')
  return {
    ...source,
    rootItemId,
    itemId: rootItemId,
    groupId,
    depth: boundedInteger(source.depth, '图谱深度', 1, 3, 2),
    limit: boundedInteger(source.limit, '图谱节点数量', 10, 1000, 160),
    typeKeys: optionalTypeKeys(source.typeKeys),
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
  load_material_group_graph: validateGroupGraph,
  load_material_relation_health: validateRelationHealth,
  load_material_relation_learning_plan: validateLearningPlan,
  load_material_relation_suggestions: validateRelationSuggestions,
  load_material_relation_summary: validateRelationSummary,
  load_material_relations: validateLoadRelations,
  rebuild_graph_projection: emptyPayload,
  save_material_relation: validateSaveRelation,
  save_material_relation_type: validateSaveRelationType,
  search_material_relation_targets: validateSearchTargets,
}
