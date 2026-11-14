import {
  allowedValue,
  nullablePositiveInteger,
  optionalClientRequestId,
  plainObject,
  positiveInteger,
  requiredString,
} from './commandSchemaUtils.mjs'

function categoryIdPayload(payload) {
  const source = { ...plainObject(payload) }
  source.id = positiveInteger(source.id, '大类 ID')
  return source
}

export function validateCreateMaterialCategory(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    requestId: optionalClientRequestId(source.requestId),
    name: requiredString(source.name, '大类名称', 80),
    parentId: nullablePositiveInteger(source.parentId, '父分类 ID'),
  }
}

export function validateRenameMaterialCategory(payload) {
  const source = categoryIdPayload(payload)
  source.name = requiredString(source.name, '大类名称', 80)
  return source
}

export function validateMoveMaterialCategory(payload) {
  const source = categoryIdPayload(payload)
  source.parentId = nullablePositiveInteger(source.parentId, '父分类 ID')
  source.beforeCategoryId = nullablePositiveInteger(source.beforeCategoryId, '分类排序位置 ID')
  return source
}

export function validateDeleteMaterialCategory(payload) {
  const source = categoryIdPayload(payload)
  source.strategy = allowedValue(source.strategy, new Set(['promote', 'subtree']), '分类删除方式', 'promote')
  source.targetCategoryId = Object.hasOwn(source, 'targetCategoryId')
    ? nullablePositiveInteger(source.targetCategoryId, '素材库转移分类 ID')
    : undefined
  return source
}

export const MATERIAL_CATEGORY_COMMAND_PAYLOAD_SCHEMAS = {
  create_material_category: validateCreateMaterialCategory,
  delete_material_category: validateDeleteMaterialCategory,
  move_material_category: validateMoveMaterialCategory,
  rename_material_category: validateRenameMaterialCategory,
}
