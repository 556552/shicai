import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeMaterialGroupOrderIds } from '../../shared/materialGroupOrdering.mjs'
import { DEFAULT_SETTINGS, loadSettings, saveSettingsToDb } from './settings.mjs'
import { restoreBackupSettings } from '../runtime/backup-restore-settings.mjs'

function connection() {
  const values = new Map()
  return {
    values,
    async query(sql, params) {
      if (sql.startsWith('INSERT INTO app_settings')) {
        for (const [key, value] of params[0]) values.set(key, value)
        return [{ affectedRows: params[0].length }]
      }
      assert.match(sql, /^SELECT setting_key, setting_value FROM app_settings/)
      return [[...values].map(([setting_key, setting_value]) => ({ setting_key, setting_value }))]
    },
  }
}

test('manual group order normalizes IDs without truncating to the pin limit', () => {
  assert.deepEqual(normalizeMaterialGroupOrderIds([3, '3', 0, -1, 2.5, true, {}, [], '9']), [3, 9])
  assert.deepEqual(normalizeMaterialGroupOrderIds('[9,3,9]'), [9, 3])
  assert.deepEqual(normalizeMaterialGroupOrderIds('broken'), [])
  const ids = Array.from({ length: 50 }, (_, index) => index + 1)
  assert.deepEqual(normalizeMaterialGroupOrderIds(ids), ids)
})

test('manual group ordering round-trips independently from pinned ordering and defaults for old settings', async () => {
  const conn = connection()
  await saveSettingsToDb(conn, { ...DEFAULT_SETTINGS, defaultGroupId: 1, pinnedMaterialGroupIds: [2, 1], materialGroupOrderIds: [3, 1, 2, 3] })
  assert.equal(conn.values.get('material_group_order_ids'), '[3,1,2]')
  const loaded = await loadSettings(conn)
  assert.deepEqual(loaded.materialGroupOrderIds, [3, 1, 2])
  assert.deepEqual(loaded.pinnedMaterialGroupIds, [2, 1])
  conn.values.delete('material_group_order_ids')
  assert.deepEqual((await loadSettings(conn)).materialGroupOrderIds, [])
})

test('backup restore maps both pinned and manual group order to new IDs and clears legacy values', async () => {
  const conn = connection()
  const context = { categoryKeyToId: new Map(), groupNameToId: new Map([['Library', 101], ['group-1', 101], ['group-2', 102]]) }
  await restoreBackupSettings(conn, { settings: { pinnedMaterialGroupIds: [2, 99, 1], materialGroupOrderIds: [1, 2, 99] } }, context)
  const loaded = await loadSettings(conn)
  assert.deepEqual(loaded.pinnedMaterialGroupIds, [102, 101])
  assert.deepEqual(loaded.materialGroupOrderIds, [101, 102])
  await restoreBackupSettings(conn, {}, context)
  const legacy = await loadSettings(conn)
  assert.deepEqual(legacy.materialGroupOrderIds, [])
  assert.deepEqual(legacy.pinnedMaterialGroupIds, [])
})