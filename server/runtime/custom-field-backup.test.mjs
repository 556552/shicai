import assert from 'node:assert/strict'
import test from 'node:test'
import { createCustomFieldBackupMapper, restoreCustomFieldValuesFromBackup, restoreFieldSchemaFromBackup } from './custom-field-backup.mjs'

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
