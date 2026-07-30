import {
  MAX_ARRAY_LENGTH,
  booleanValue,
  normalizedWeightValue,
  nullablePositiveInteger,
  objectArray,
  objectOrEmpty,
  optionalString,
  requiredString,
  requiredText,
  stringArray,
} from './commandSchemaUtils.mjs'

export function validateEphemeralRandomCandidates(value) {
  return objectArray(value, '临时候选池', MAX_ARRAY_LENGTH).map((candidate, index) => {
    const label = `临时候选 ${index + 1}`
    const id = requiredString(candidate.id ?? `candidate-${index + 1}`, `${label} ID`, 120)
    return {
      id,
      groupId: nullablePositiveInteger(candidate.groupId, `${label}素材库 ID`),
      value: requiredText(candidate.value, `${label}内容`),
      weight: normalizedWeightValue(candidate.weight, `${label}权重`, 1),
      enabled: booleanValue(candidate.enabled, `${label}启用状态`, true),
      uniqueKey: optionalString(candidate.uniqueKey, `${label}唯一键`, 200) ?? id,
      tags: stringArray(candidate.tags, `${label}标签`, 100),
      itemType: optionalString(candidate.itemType, `${label}类型`, 40) ?? 'text',
      customFields: objectOrEmpty(candidate.customFields, `${label}自定义字段`),
      item: objectOrEmpty(candidate.item, `${label}数据`),
    }
  })
}
