import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizePinnedMaterialCategoryIds } from '../../shared/materialCategoryPins.mjs'
import { DEFAULT_SETTINGS, loadSettings, saveSettingsToDb, settingsAffectMemoryData } from './settings.mjs'
import { restoreBackupSettings } from '../runtime/backup-restore-settings.mjs'

function settingsConnection() {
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

test('category pin normalization keeps all valid categories without applying the shortcut limit', () => {
  assert.deepEqual(normalizePinnedMaterialCategoryIds(null), [])
  assert.deepEqual(normalizePinnedMaterialCategoryIds('{broken'), [])
  assert.deepEqual(normalizePinnedMaterialCategoryIds([3, '3', 0, -1, 2.5, true, {}, [], '9']), [3, 9])
  assert.deepEqual(normalizePinnedMaterialCategoryIds('[9,3,9]'), [9, 3])
  const ids = Array.from({ length: 20 }, (_, index) => index + 1)
  assert.deepEqual(normalizePinnedMaterialCategoryIds(ids), ids)
})

test('category pins round-trip through app settings independently from group pins and memory settings', async () => {
  const conn = settingsConnection()
  const settings = { ...DEFAULT_SETTINGS, defaultGroupId: 1, pinnedMaterialGroupIds: [7], pinnedMaterialCategoryIds: [9, '3', 9, -1] }
  await saveSettingsToDb(conn, settings)
  assert.equal(conn.values.get('material_pinned_category_ids'), '[9,3]')
  const loaded = await loadSettings(conn)
  assert.deepEqual(loaded.pinnedMaterialCategoryIds, [9, 3])
  assert.deepEqual(loaded.pinnedMaterialGroupIds, [7])
  assert.equal(settingsAffectMemoryData(DEFAULT_SETTINGS, loaded), false)
  conn.values.delete('material_pinned_category_ids')
  assert.deepEqual((await loadSettings(conn)).pinnedMaterialCategoryIds, [])
})

test('material outline keeps nested branches across reloads and distinguishes all expanded from unset', async () => {
  const conn = settingsConnection()
  const defaults = { ...DEFAULT_SETTINGS, defaultGroupId: 1 }
  await saveSettingsToDb(conn, defaults)
  assert.equal((await loadSettings(conn)).materialOutline, null)
  const branches = { unclassified: false, 'library:3': true, 'library:4': false }
  for (const collapsedIds of [[9, 12], []]) {
    const materialOutline = { collapsedIds, branches }
    await saveSettingsToDb(conn, { ...defaults, materialOutline })
    await saveSettingsToDb(conn, defaults)
    assert.deepEqual((await loadSettings(conn)).materialOutline, materialOutline)
  }
  conn.values.set('material_outline', '{broken')
  assert.equal((await loadSettings(conn)).materialOutline, null)
})

test('backup restoration remaps pinned category IDs and drops missing or legacy references', async () => {
  const conn = settingsConnection()
  const context = { categoryKeyToId: new Map([['category-3', 103], ['category-9', 109]]), groupNameToId: new Map([['Library', 1]]) }
  const restored = await restoreBackupSettings(conn, { settings: { pinnedMaterialCategoryIds: [9, 77, 3] } }, context)
  assert.deepEqual(restored.restoredSettings.pinnedMaterialCategoryIds, [109, 103])
  assert.deepEqual((await loadSettings(conn)).pinnedMaterialCategoryIds, [109, 103])
  await restoreBackupSettings(conn, {}, context)
  assert.deepEqual((await loadSettings(conn)).pinnedMaterialCategoryIds, [])
})