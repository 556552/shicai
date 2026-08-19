import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createBackupData } from './backup-create.mjs'
import { restoreBackupLocalAutomation } from './backup-local-automation.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

const activeDefinition = {
  matchStrategy: 'best_match',
  maxTracks: 12,
  storefront: 'us',
  targetMode: 'managed_playlist',
  managedPlaylistName: '备份受管播放列表',
  queueMode: 'replace',
  startPlayback: true,
  internalHint: 'RECIPE_PRIVATE_VALUE',
}

async function insertLocalAutomationState(connection) {
  const now = Date.now()
  const [activeRecipe] = await connection.execute(`
    INSERT INTO local_automation_recipes
      (revision, name, recipe_type, enabled, definition_json, created_by, created_at_ms, updated_at_ms)
    VALUES (1, '应恢复的配方', 'apple_music_queue', 1, ?, 'PRIVATE_RECIPE_AUTHOR', ?, ?)
  `, [JSON.stringify(activeDefinition), now, now])
  const recipeId = Number(activeRecipe.insertId)
  await connection.execute(`
    INSERT INTO local_automation_recipes
      (revision, name, recipe_type, enabled, definition_json, created_by, created_at_ms, updated_at_ms)
    VALUES (1, '禁用配方不应备份', 'apple_music_queue', 0, '{}', 'PRIVATE_DISABLED_AUTHOR', ?, ?)
  `, [now, now])
  await connection.execute(`
    INSERT INTO local_automation_recipes
      (revision, name, recipe_type, enabled, definition_json, created_by, deleted_at_ms, created_at_ms, updated_at_ms)
    VALUES (1, '已删除配方不应备份', 'apple_music_queue', 1, '{}', 'PRIVATE_DELETED_AUTHOR', ?, ?, ?)
  `, [now, now, now])
  await connection.execute(`
    INSERT INTO local_automation_devices
      (id, label, platform, capabilities_json, public_key, agent_token_hash, agent_version, status,
       paired_at_ms, last_seen_at_ms, created_at_ms, updated_at_ms)
    VALUES ('device_backup_001', 'PRIVATE_DEVICE_LABEL', 'macos', '["apple_music_playlist"]',
            'PRIVATE_DEVICE_PUBLIC_KEY', 'PRIVATE_AGENT_TOKEN_HASH', 'PRIVATE_AGENT_VERSION', 'active', ?, ?, ?, ?)
  `, [now, now, now, now])
  await connection.execute(`
    INSERT INTO local_automation_pairings
      (id, device_label, platform, capabilities_json, pairing_code_hash, status, expires_at_ms, device_id,
       claimed_at_ms, created_by, created_at_ms, updated_at_ms)
    VALUES ('pair_backup_001', 'PRIVATE_PAIRING_LABEL', 'macos', '["apple_music_playlist"]',
            'PRIVATE_PAIRING_CODE_HASH', 'claimed', ?, 'device_backup_001', ?, 'PRIVATE_PAIRING_AUTHOR', ?, ?)
  `, [now + 60_000, now, now, now])
  const [plan] = await connection.execute(`
    INSERT INTO local_automation_plans
      (recipe_id, recipe_snapshot_json, device_id, status, status_message, dry_run, input_json, preview_json,
       action_kind, action_payload_json, expires_at_ms, created_by, created_at_ms, updated_at_ms)
    VALUES (?, '{"private":"PRIVATE_RECIPE_SNAPSHOT"}', 'device_backup_001', 'queued', 'PRIVATE_PLAN_MESSAGE', 0,
            '{"private":"PRIVATE_PLAN_INPUT"}', '[]', 'apple_music.playlist',
            '{"private":"PRIVATE_ACTION_PAYLOAD"}', ?, 'PRIVATE_PLAN_AUTHOR', ?, ?)
  `, [recipeId, now + 60_000, now, now])
  const planId = Number(plan.insertId)
  const [run] = await connection.execute(`
    INSERT INTO local_automation_runs
      (plan_id, device_id, status, status_message, action_kind, action_payload_json, created_at_ms, updated_at_ms)
    VALUES (?, 'device_backup_001', 'queued', 'PRIVATE_RUN_MESSAGE', 'apple_music.playlist',
            '{"private":"PRIVATE_RUN_PAYLOAD"}', ?, ?)
  `, [planId, now, now])
  const runId = Number(run.insertId)
  await connection.execute(`
    INSERT INTO local_automation_jobs
      (id, run_id, device_id, status, status_message, action_kind, action_payload_json, lease_token_hash,
       item_results_json, created_at_ms, updated_at_ms)
    VALUES ('job_backup_001', ?, 'device_backup_001', 'queued', 'PRIVATE_JOB_MESSAGE', 'apple_music.playlist',
            '{"private":"PRIVATE_JOB_PAYLOAD"}', 'PRIVATE_LEASE_TOKEN_HASH',
            '[{"private":"PRIVATE_JOB_RESULT"}]', ?, ?)
  `, [runId, now, now])
  await connection.execute(`
    INSERT INTO local_automation_events
      (entity_type, entity_id, event_type, actor, details_json, created_at_ms)
    VALUES ('job', 'job_backup_001', 'created', 'PRIVATE_EVENT_ACTOR',
            '{"private":"PRIVATE_EVENT_DETAILS"}', ?)
  `, [now])
}

async function rowCount(connection, table) {
  const [rows] = await connection.query(`SELECT COUNT(*) AS count FROM ${table}`)
  return Number(rows[0].count)
}

test('backup restores only normalized active local automation recipes and clears runtime state', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    await insertLocalAutomationState(connection)

    await assert.rejects(
      () => restoreBackupLocalAutomation(connection, {
        localAutomationRecipes: [{ name: '无效配方', recipeType: 'unsupported', definition: {} }],
      }),
      /类型不支持/,
    )
    assert.equal(await rowCount(connection, 'local_automation_devices'), 1)
    assert.equal(await rowCount(connection, 'local_automation_recipes'), 3)

    const backup = await createBackupData(connection, { assetMode: 'omit' })
    assert.equal(backup.localAutomationRecipes.length, 1)
    assert.deepEqual(Object.keys(backup.localAutomationRecipes[0]).sort(), ['definition', 'name', 'recipeType'])
    assert.deepEqual(backup.localAutomationRecipes[0], {
      name: '应恢复的配方',
      recipeType: 'apple_music_queue',
      definition: {
        matchStrategy: 'best_match',
        maxTracks: 12,
        storefront: 'US',
        queueMode: 'replace',
        targetMode: 'managed_playlist',
        managedPlaylistName: '备份受管播放列表',
        startPlayback: true,
      },
    })
    const serializedBackup = JSON.stringify(backup)
    for (const privateValue of [
      'RECIPE_PRIVATE_VALUE',
      'PRIVATE_RECIPE_AUTHOR',
      'PRIVATE_DISABLED_AUTHOR',
      'PRIVATE_DELETED_AUTHOR',
      'PRIVATE_DEVICE_LABEL',
      'PRIVATE_DEVICE_PUBLIC_KEY',
      'PRIVATE_AGENT_TOKEN_HASH',
      'PRIVATE_PAIRING_LABEL',
      'PRIVATE_PAIRING_CODE_HASH',
      'PRIVATE_PAIRING_AUTHOR',
      'PRIVATE_PLAN_INPUT',
      'PRIVATE_ACTION_PAYLOAD',
      'PRIVATE_PLAN_AUTHOR',
      'PRIVATE_RUN_PAYLOAD',
      'PRIVATE_LEASE_TOKEN_HASH',
      'PRIVATE_JOB_RESULT',
      'PRIVATE_EVENT_ACTOR',
      'PRIVATE_EVENT_DETAILS',
    ]) {
      assert.equal(serializedBackup.includes(privateValue), false, `${privateValue} 不得进入备份`)
    }

    await restoreBackupData(connection, backup)
    const [recipes] = await connection.query(`
      SELECT name, recipe_type, enabled, definition_json, created_by, deleted_at_ms
      FROM local_automation_recipes
      ORDER BY id ASC
    `)
    assert.equal(recipes.length, 1)
    assert.equal(recipes[0].name, '应恢复的配方')
    assert.equal(recipes[0].recipe_type, 'apple_music_queue')
    assert.equal(Number(recipes[0].enabled), 1)
    assert.equal(recipes[0].created_by, 'backup_restore')
    assert.equal(recipes[0].deleted_at_ms, null)
    assert.deepEqual(JSON.parse(recipes[0].definition_json), backup.localAutomationRecipes[0].definition)
    for (const table of [
      'local_automation_events',
      'local_automation_jobs',
      'local_automation_runs',
      'local_automation_plans',
      'local_automation_pairings',
      'local_automation_devices',
    ]) {
      assert.equal(await rowCount(connection, table), 0, `${table} 必须在恢复时清空`)
    }

    const legacyBackup = { ...backup }
    delete legacyBackup.localAutomationRecipes
    await restoreBackupData(connection, legacyBackup)
    for (const table of [
      'local_automation_events',
      'local_automation_jobs',
      'local_automation_runs',
      'local_automation_plans',
      'local_automation_pairings',
      'local_automation_devices',
      'local_automation_recipes',
    ]) {
      assert.equal(await rowCount(connection, table), 0, `旧版备份恢复后 ${table} 必须清空`)
    }
  } finally {
    await connection.end()
  }
})
