import assert from 'node:assert/strict'
import test from 'node:test'
import { createCustomFieldBackupMapper, restoreCustomFieldValuesFromBackup, restoreFieldSchemaFromBackup } from './custom-field-backup.mjs'
import { mergeMaterialFieldSchemas, remapCustomFieldValues } from '../../shared/customFields.mjs'

test('custom field backup remaps relation groups and material ids', () => {
  const groups = [
    { id: 1, field_schema_json: JSON.stringify({ fields: [{ id: 'links', name: '关联', type: 'relation', relationGroupId: 2 }] }) },
    { id: 2, field_schema_json: null },
  ]
  const items = [
    { id: 10, group_id: 1, custom_fields_json: JSON.stringify({ links: [20] }) },
    { id: 20, group_id: 2, custom_fields_json: null },
  ]
  const mapper = createCustomFieldBackupMapper(groups, items, new Map([[1, 'group-1'], [2, 'group-2']]))
  const backupSchema = mapper.schemaForGroup(1)
  const backupValues = mapper.valuesForItem(items[0])
  assert.equal(backupSchema.fields[0].relationGroupBackupId, 'group-2')
  assert.deepEqual(backupValues, { links: ['item-20'] })

  const restoredSchema = restoreFieldSchemaFromBackup(backupSchema, new Map([['group-2', 102]]))
  const restoredValues = restoreCustomFieldValuesFromBackup(backupValues, restoredSchema, new Map([['item-20', 220]]))
  assert.equal(restoredSchema.fields[0].relationGroupId, 102)
  assert.deepEqual(restoredValues, { links: [220] })
})

test('custom field merge remaps incompatible definitions that share an id', () => {
  const merged = mergeMaterialFieldSchemas(
    { fields: [{ id: 'status', name: '状态', type: 'number' }] },
    { fields: [{ id: 'status', name: '负责人', type: 'text' }] },
  )

  assert.equal(merged.schema.fields.length, 2)
  assert.equal(merged.schema.fields[0].id, 'status')
  assert.equal(merged.schema.fields[1].id, 'status_merged')
  assert.deepEqual(remapCustomFieldValues({ status: '张三' }, merged.idMap), { status_merged: '张三' })
})

test('custom field merge keeps compatible select options from both libraries', () => {
  const merged = mergeMaterialFieldSchemas(
    { fields: [{ id: 'level', name: '等级', type: 'single_select', options: ['高'] }] },
    { fields: [{ id: 'other_level', name: '等级', type: 'single_select', options: ['低'] }] },
  )

  assert.deepEqual(merged.schema.fields[0].options, ['高', '低'])
  assert.equal(merged.idMap.other_level, 'level')
})
