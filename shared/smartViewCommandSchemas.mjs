import {
  MAX_ARRAY_LENGTH,
  allowedValue,
  booleanValue,
  boundedInteger,
  objectArray,
  objectOrEmpty,
  optionalString,
  plainObject,
  positiveInteger,
  positiveIntegerArray,
  requiredString,
  stringArray,
} from './commandSchemaUtils.mjs'

const SMART_VIEW_MATCH_MODES = new Set(['all', 'any'])
const SMART_VIEW_FIELDS = new Set([
  'created_at',
  'last_used_at',
  'miss_rounds',
  'weight',
  'tags',
  'ocr_review',
  'favorite',
  'reviewed',
  'reading_status',
  'learning_score',
  'learning_attempts',
  'learning_error',
  'learning_last_at',
  'source',
  'item_type',
  'relation',
])
const SMART_VIEW_OPERATORS = {
  created_at: new Set(['within_days', 'older_than_days']),
  last_used_at: new Set(['unused_days', 'used_within_days', 'never']),
  miss_rounds: new Set(['gte', 'lte']),
  weight: new Set(['gt', 'gte', 'eq', 'lte', 'lt']),
  tags: new Set(['contains_any', 'contains_all', 'excludes']),
  ocr_review: new Set(['is']),
  favorite: new Set(['is']),
  reviewed: new Set(['is']),
  reading_status: new Set(['is']),
  learning_score: new Set(['gte', 'lte']),
  learning_attempts: new Set(['gte', 'lte']),
  learning_error: new Set(['is']),
  learning_last_at: new Set(['unused_days', 'used_within_days', 'never']),
  source: new Set(['contains']),
  item_type: new Set(['in']),
  relation: new Set(['exists', 'type_is', 'related_to']),
}
const SMART_VIEW_ITEM_TYPES = new Set(['text', 'image', 'gallery', 'mixed'])
const SMART_VIEW_READING_STATUSES = new Set(['unread', 'reading', 'read'])

function validateSmartViewCondition(value, index) {
  const source = objectOrEmpty(value, `智能集合条件 ${index + 1}`)
  const field = allowedValue(source.field, SMART_VIEW_FIELDS, '智能集合条件字段', 'created_at')
  const allowedOperators = SMART_VIEW_OPERATORS[field]
  const operator = allowedValue(source.operator, allowedOperators, '智能集合条件操作符', [...allowedOperators][0])
  let conditionValue = source.value
  if (['created_at', 'last_used_at', 'miss_rounds', 'weight', 'learning_score', 'learning_attempts', 'learning_last_at'].includes(field)) {
    if (`${conditionValue ?? ''}`.trim() === '') throw new Error(`智能集合条件 ${index + 1} 的数值不能为空`)
    const number = Number(conditionValue)
    if (!Number.isFinite(number) || number < 0 || number > 1_000_000) throw new Error(`智能集合条件 ${index + 1} 的数值不正确`)
    conditionValue = field === 'weight' ? Math.round(number * 1000) / 1000 : Math.floor(number)
  } else if (['tags', 'item_type'].includes(field)) {
    conditionValue = stringArray(conditionValue, `智能集合条件 ${index + 1} 的值`, 100)
    if (!conditionValue.length) throw new Error(`智能集合条件 ${index + 1} 的值不能为空`)
    if (field === 'item_type') {
      conditionValue = conditionValue.map((itemType) =>
        allowedValue(itemType, SMART_VIEW_ITEM_TYPES, `智能集合条件 ${index + 1} 的素材类型`))
    }
  } else if (['ocr_review', 'favorite', 'reviewed'].includes(field)) {
    conditionValue = booleanValue(conditionValue, `智能集合条件 ${index + 1} 的值`, true)
  } else if (field === 'reading_status') {
    conditionValue = allowedValue(conditionValue, SMART_VIEW_READING_STATUSES, `智能集合条件 ${index + 1} 的阅读状态`, 'unread')
  } else if (field === 'relation') {
    if (operator === 'exists') {
      conditionValue = booleanValue(conditionValue, `智能集合条件 ${index + 1} 的值`, true)
    } else if (operator === 'related_to') {
      conditionValue = positiveInteger(conditionValue, `智能集合条件 ${index + 1} 的关联素材`)
    } else {
      conditionValue = requiredString(conditionValue, `智能集合条件 ${index + 1} 的关系类型`, 64)
    }
  } else {
    conditionValue = requiredString(conditionValue, `智能集合条件 ${index + 1} 的值`, 240)
  }
  return { field, operator, value: conditionValue }
}

export function validateSmartViewRule(value) {
  const source = objectOrEmpty(value, '智能集合规则')
  return {
    version: 1,
    match: allowedValue(source.match, SMART_VIEW_MATCH_MODES, '智能集合匹配方式', 'all'),
    groupIds: [...new Set(positiveIntegerArray(source.groupIds ?? [], '智能集合素材库范围', 5000))],
    conditions: objectArray(source.conditions, '智能集合条件', Math.min(50, MAX_ARRAY_LENGTH))
      .map(validateSmartViewCondition),
  }
}

function validateListSmartViews() {
  return {}
}

function validateSaveSmartView(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    id: source.id === undefined || source.id === null ? null : positiveInteger(source.id, '智能集合 ID'),
    name: requiredString(source.name, '智能集合名称', 120),
    description: optionalString(source.description, '智能集合说明', 500) ?? '',
    rule: validateSmartViewRule(source.rule),
  }
}

function validateDeleteSmartView(payload) {
  const source = plainObject(payload)
  return { ...source, id: positiveInteger(source.id, '智能集合 ID') }
}

function validatePreviewSmartView(payload) {
  const source = plainObject(payload)
  const id = source.id === undefined || source.id === null ? null : positiveInteger(source.id, '智能集合 ID')
  if (!id && source.rule === undefined) throw new Error('请选择智能集合或提供预览规则')
  return {
    ...source,
    id,
    rule: source.rule === undefined ? undefined : validateSmartViewRule(source.rule),
    limit: boundedInteger(source.limit, '智能集合预览数量', 1, 100, 8),
  }
}

function validateLoadSmartViewItems(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    id: positiveInteger(source.id, '智能集合 ID'),
    limit: boundedInteger(source.limit, '智能集合素材数量', 1, 200_000, 50_000),
  }
}

export const SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS = {
  delete_smart_view: validateDeleteSmartView,
  list_smart_views: validateListSmartViews,
  load_smart_view_items: validateLoadSmartViewItems,
  preview_smart_view: validatePreviewSmartView,
  save_smart_view: validateSaveSmartView,
}
