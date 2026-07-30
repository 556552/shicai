import { normalizeCustomFieldValues, normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'
import { parseJsonObject } from '../utils/json.mjs'

// 中文注释：备份使用稳定键保存关联，恢复时再映射到新数据库 ID，避免自增 ID 变化导致关联失效。
export function createCustomFieldBackupMapper(groupRows, itemRows, groupBackupIdById) {
  const itemIdToBackupId = new Map(itemRows.map((item) => [Number(item.id), `item-${item.id}`]))
  const schemas = new Map(groupRows.map((group) => [
    Number(group.id),
    normalizeMaterialFieldSchema(parseJsonObject(group.field_schema_json)),
  ]))
  return {
    itemIdToBackupId,
    schemaForGroup(groupId) {
      const schema = schemas.get(Number(groupId)) ?? normalizeMaterialFieldSchema({})
      return {
        ...schema,
        fields: schema.fields.map((field) => field.type === 'relation'
          ? { ...field, relationGroupBackupId: groupBackupIdById.get(Number(field.relationGroupId)) ?? null, relationGroupId: undefined }
          : field),
      }
    },
    valuesForItem(item) {
      const values = parseJsonObject(item.custom_fields_json) ?? {}
      for (const field of schemas.get(Number(item.group_id))?.fields ?? []) {
        if (field.type !== 'relation' || !Array.isArray(values[field.id])) continue
        values[field.id] = values[field.id].map((id) => itemIdToBackupId.get(Number(id))).filter(Boolean)
      }
      return values
    },
  }
}

export function restoreFieldSchemaFromBackup(value, groupNameToId) {
  const source = parseJsonObject(value) ?? {}
  const schema = normalizeMaterialFieldSchema(source)
  const sourceFields = Array.isArray(source.fields) ? source.fields : []
  return normalizeMaterialFieldSchema({
    ...schema,
    fields: schema.fields.map((field) => {
      const sourceField = sourceFields.find((entry) => entry?.id === field.id) ?? {}
      if (field.type !== 'relation') return field
      const backupKey = `${sourceField.relationGroupBackupId ?? ''}`.trim()
      const legacyKey = sourceField.relationGroupId ? `group-${sourceField.relationGroupId}` : ''
      return { ...field, relationGroupId: groupNameToId.get(backupKey || legacyKey) ?? null }
    }),
  })
}

export function restoreCustomFieldValuesFromBackup(value, schema, itemKeyToId) {
  const values = parseJsonObject(value) ?? {}
  for (const field of schema.fields) {
    if (field.type !== 'relation' || !Array.isArray(values[field.id])) continue
    values[field.id] = values[field.id].map((key) => itemKeyToId.get(`${key}`) ?? itemKeyToId.get(`item-${key}`)).filter(Boolean)
  }
  return normalizeCustomFieldValues(schema, values)
}
