import {
  allowedValue,
  nullablePositiveInteger,
  plainObject,
  positiveInteger,
  requiredString,
} from './commandSchemaUtils.mjs'

function categoryIdPayload(payload) {
  const source = plainObject(payload)
  return { ...source, id: positiveInteger(source.id, '大类 ID') }
}

export function validateCreateMaterialCategory(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    name: requiredString(source.name, '大类名称', 80),
    parentId: nullablePositiveInteger(source.parentId, '父分类 ID'),
  }
}

export function validateRenameMaterialCategory(payload) {
  const source = categoryIdPayload(payload)
  return { ...source, name: requiredString(source.name, '大类名称', 80) }
}

export function validateMoveMaterialCategory(payload) {
  const source = categoryIdPayload(payload)
  return {
    ...source,
    parentId: nullablePositiveInteger(source.parentId, '父分类 ID'),
    beforeCategoryId: nullablePositiveInteger(source.beforeCategoryId, '分类排序位置 ID'),
  }
}

export function validateDeleteMaterialCategory(payload) {
  const source = categoryIdPayload(payload)
  return {
    ...source,
    strategy: allowedValue(source.strategy, new Set(['promote', 'subtree']), '分类删除方式', 'promote'),
    targetCategoryId: Object.hasOwn(source, 'targetCategoryId')
      ? nullablePositiveInteger(source.targetCategoryId, '素材库转移分类 ID')
      : undefined,
  }
}
