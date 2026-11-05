import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_SETTINGS } from '../db/settings.mjs'
import { SYSTEM_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/systemCommandSchemas.mjs'
import { mutationRequestHash } from '../runtime/idempotency.mjs'
import { createAccessRepository } from './access.repository.mjs'

test('save_app_settings merges a partial patch under the settings transaction and hashes its mode', async () => {
  const events = []
  let savedSettings = null
  let saveCount = 0
  let requestInsert = null
  let requestStored = false
  let currentSettings = {
    ...DEFAULT_SETTINGS,
    defaultGroupId: 17,
    theme: 'light',
    memoryEnabled: false,
    memoryWebPushEnabled: true,
  }
  const connection = {
    beginTransaction: async () => { events.push('begin') },
    commit: async () => { events.push('commit') },
    rollback: async () => { events.push('rollback') },
    execute: async (sql, params) => {
      if (sql.includes('INSERT IGNORE INTO mutation_requests')) {
        requestInsert = params
        if (!requestStored) {
          requestStored = true
          return [{ affectedRows: 1 }, []]
        }
        return [{ affectedRows: 0 }, []]
      }
      if (sql.includes('SELECT command_name, request_hash FROM mutation_requests')) {
        return [[{ command_name: requestInsert[1], request_hash: requestInsert[2] }], []]
      }
      throw new Error(`unexpected execute: ${sql}`)
    },
    query: async (sql) => {
      if (sql.includes('DELETE FROM mutation_requests')) return [{ affectedRows: 0 }, []]
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  const repository = createAccessRepository({
    DEFAULT_SETTINGS,
    MEMORY_ALGORITHM_VERSION: 'test',
    appData: async (groupId) => ({ groupId }),
    loadSettings: async (_conn, options) => {
      events.push('load')
      assert.equal(options?.forUpdate, true)
      return currentSettings
    },
    saveSettingsToDb: async (_conn, settings) => {
      events.push('save')
      savedSettings = settings
      saveCount += 1
    },
    updateAutomationTask: async () => { events.push('automation') },
    withConfiguredConn: (handler) => handler(connection),
  })
  const patch = { theme: 'dark', memoryWebPushEnabled: false }

  const result = await repository.save_app_settings({
    settings: patch,
    partial: true,
    requestId: 'partial-settings-1',
  })

  assert.deepEqual(events, ['begin', 'load', 'save', 'commit', 'automation'])
  assert.equal(savedSettings.theme, 'dark')
  assert.equal(savedSettings.defaultGroupId, 17)
  assert.equal(savedSettings.memoryEnabled, false)
  assert.equal(result.data.groupId, 17)
  assert.deepEqual(requestInsert, [
    'partial-settings-1',
    'save_app_settings',
    mutationRequestHash({ partial: true, settings: patch }),
  ])

  currentSettings = {
    ...savedSettings,
    defaultGroupId: 18,
    theme: 'system',
    memoryWebPushEnabled: true,
  }
  const retried = await repository.save_app_settings({
    settings: patch,
    partial: true,
    requestId: 'partial-settings-1',
  })
  assert.equal(saveCount, 1)
  assert.equal(retried.data.groupId, 18)
  assert.equal(events.filter((event) => event === 'automation').length, 1)
})

test('drag updates from two device snapshots replay against the locked material order', async () => {
  const groups = [
    { id: 10, category_id: 1, parent_group_id: null }, { id: 11, category_id: 1, parent_group_id: null },
    { id: 20, category_id: null, parent_group_id: 12 }, { id: 21, category_id: null, parent_group_id: 12 },
  ]
  let stored = { ...DEFAULT_SETTINGS, memoryWebPushEnabled: true }
  const connection = {
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {},
    query: async () => [groups],
  }
  const repository = createAccessRepository({
    DEFAULT_SETTINGS,
    withConfiguredConn: (handler) => handler(connection),
    loadSettings: async (_conn, options) => {
      assert.equal(options.forUpdate, true)
      return stored
    },
    saveSettingsToDb: async (_conn, settings) => { stored = settings },
    appData: async () => ({ settings: stored }),
  })
  const move = (sourceId, targetId, materialGroupOrderIds) => repository.save_app_settings(SYSTEM_COMMAND_PAYLOAD_SCHEMAS.save_app_settings({
    partial: true,
    settings: { materialGroupOrderIds, materialGroupOrderMove: { sourceId, targetId, position: 'before' } },
  }))
  await move(11, 10, [11, 10, 20, 21])
  const result = await move(21, 20, [10, 11, 21, 20])
  assert.deepEqual(result.data.settings.materialGroupOrderIds, [11, 10, 21, 20])
  assert.equal(Object.hasOwn(stored, 'materialGroupOrderMove'), false)
  await assert.rejects(move(11, 20, [10, 11, 21, 20]), /素材库排序范围已变化/)
  assert.deepEqual(stored.materialGroupOrderIds, [11, 10, 21, 20])
})

test('pin and removal actions preserve the latest order when compatibility arrays are stale', async () => {
  let stored = { ...DEFAULT_SETTINGS, memoryWebPushEnabled: true,
    pinnedMaterialGroupIds: [13, 12, 20, 21], materialGroupOrderIds: [11, 10, 13, 12, 20, 21] }
  let restored = false
  const connection = {
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {},
    query: async (_sql, ids) => [ids.map((id) => ({ id }))],
    execute: async () => [[{ id: 20, usable: Number(restored) }, { id: 21, usable: Number(restored) }]],
  }
  const repository = createAccessRepository({
    DEFAULT_SETTINGS,
    withConfiguredConn: (handler) => handler(connection),
    loadSettings: async (_conn, options) => { assert.equal(options.forUpdate, true); return stored },
    saveSettingsToDb: async (_conn, settings) => { stored = settings },
    appData: async () => ({ settings: stored }),
  })
  const save = (settings) => repository.save_app_settings(SYSTEM_COMMAND_PAYLOAD_SCHEMAS.save_app_settings({ partial: true, settings }))
  const stale = { pinnedMaterialGroupIds: [12, 13, 20, 21], materialGroupOrderIds: [10, 11, 12, 13, 20, 21] }
  await save({ ...stale, materialGroupPinChange: { groupId: 11, pinned: true } })
  assert.deepEqual(stored.pinnedMaterialGroupIds, [11, 13, 12, 20, 21])
  await save({ ...stale, materialGroupPinChange: { groupId: 12, pinned: true } })
  assert.deepEqual(stored.pinnedMaterialGroupIds, [11, 13, 12, 20, 21])
  await save({ ...stale, materialGroupPinChange: { groupId: 12, pinned: false } })
  assert.deepEqual(stored.pinnedMaterialGroupIds, [11, 13, 20, 21])
  restored = true
  await save({ ...stale, materialGroupOrderRemove: { groupId: 20 } })
  assert.deepEqual(stored.pinnedMaterialGroupIds, [11, 13, 20, 21])
  assert.deepEqual(stored.materialGroupOrderIds, [11, 10, 13, 12, 20, 21])
  restored = false
  await save({ ...stale, materialGroupOrderRemove: { groupId: 20 } })
  assert.deepEqual(stored.pinnedMaterialGroupIds, [11, 13])
  assert.deepEqual(stored.materialGroupOrderIds, [11, 10, 13, 12])
  assert.equal(Object.hasOwn(stored, 'materialGroupPinChange'), false)
  assert.equal(Object.hasOwn(stored, 'materialGroupOrderRemove'), false)

  stored.pinnedMaterialGroupIds = [1, 2, 3, 4, 5, 6, 7, 8]
  await assert.rejects(save({ materialGroupPinChange: { groupId: 11, pinned: true } }), { statusCode: 409 })
  assert.deepEqual(stored.pinnedMaterialGroupIds, [1, 2, 3, 4, 5, 6, 7, 8])
})

test('settings accept one explicit material order action per partial request', () => {
  const validate = SYSTEM_COMMAND_PAYLOAD_SCHEMAS.save_app_settings
  const pin = { materialGroupPinChange: { groupId: 1, pinned: false } }
  const remove = { materialGroupOrderRemove: { groupId: 1 } }
  assert.deepEqual(validate({ partial: true, settings: pin }).settings, pin)
  assert.deepEqual(validate({ partial: true, settings: remove }).settings, remove)
  assert.throws(() => validate({ settings: pin }), /局部设置更新/)
  assert.throws(() => validate({ partial: true, settings: { ...pin, ...remove } }), /只能提交一个/)
  assert.throws(() => validate({ partial: true, settings: { materialGroupPinChange: { groupId: 1 } } }), /布尔值/)
})