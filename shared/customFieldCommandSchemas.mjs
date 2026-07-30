import {
  MAX_COMPLEX_MATERIAL_ITEMS,
  allowedValue,
  booleanValue,
  normalizedWeightValue,
  objectArray,
  objectOrEmpty,
  optionalClientRequestId,
  optionalString,
  optionalText,
  plainObject,
  positiveInteger,
  requiredString,
  requiredText,
} from './commandSchemaUtils.mjs'
import { normalizeCustomFieldFilters, normalizeMaterialFieldSchema } from './customFields.mjs'

export function validateCustomFieldQuery(source) {
  const sort = source.customFieldSort === undefined || source.customFieldSort === null
    ? null
    : objectOrEmpty(source.customFieldSort, '自定义字段排序')
  return {
    customFieldFilters: normalizeCustomFieldFilters(source.customFieldFilters),
    customFieldSort: sort ? {
      fieldId: requiredString(sort.fieldId, '自定义字段排序字段', 80),
      direction: allowedValue(sort.direction, new Set(['asc', 'desc']), '自定义字段排序方向', 'asc'),
    } : null,
    customFieldGroupBy: optionalString(source.customFieldGroupBy, '自定义字段分组', 80) ?? '',
  }
}

function validateSaveGroupFieldSchema(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    id: positiveInteger(source.id, '素材库 ID'),
    fieldSchema: normalizeMaterialFieldSchema(source.fieldSchema),
  }
}

function validateAddItemsWithFields(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    groupId: positiveInteger(source.groupId, '素材库 ID'),
    entries: objectArray(source.entries, '字段素材', MAX_COMPLEX_MATERIAL_ITEMS).map((entry, index) => ({
      ...entry,
      value: requiredText(entry.value, `字段素材 ${index + 1} 内容`),
      title: optionalText(entry.title, `字段素材 ${index + 1} 标题`, 1000),
      enabled: booleanValue(entry.enabled, `字段素材 ${index + 1} 启用状态`, true),
      weight: normalizedWeightValue(entry.weight),
      customFields: objectOrEmpty(entry.customFields, `字段素材 ${index + 1} 自定义字段`),
    })),
    autoDeduplicate: booleanValue(source.autoDeduplicate, '自动去重', true),
  }
}

function validateUpdateItemCustomFields(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    id: positiveInteger(source.id, '素材 ID'),
    customFields: objectOrEmpty(source.customFields, '自定义字段'),
    ...(source.expectedRevision === undefined ? {} : { expectedRevision: positiveInteger(source.expectedRevision, '数据版本') }),
    ...(source.requestId === undefined ? {} : { requestId: optionalClientRequestId(source.requestId) }),
  }
}

export const CUSTOM_FIELD_COMMAND_PAYLOAD_SCHEMAS = {
  add_items_with_fields: validateAddItemsWithFields,
  save_group_field_schema: validateSaveGroupFieldSchema,
  update_item_custom_fields: validateUpdateItemCustomFields,
}
