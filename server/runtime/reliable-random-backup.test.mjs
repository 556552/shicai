import assert from 'node:assert/strict'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createBackupData } from './backup-create.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { createBackupZip, inspectBackupZip, restoreBackupZip } from './backup-zip.mjs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMysqlConnection } from '../db/connection.mjs'
import { createReliableRandomSchema } from './reliable-random-schema.mjs'
import { createReliableRandomRepository, reliableRandomHash } from '../domain/reliablerandom.repository.mjs'
import { loadBackupReliableRandom, prepareReliableRandomRestore, restoreBackupReliableRandom } from './reliable-random-backup.mjs'

async function fixture() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createReliableRandomSchema(conn)
  const commands = createReliableRandomRepository({ withConfiguredConn: (handler) => handler(conn) })
  return { conn, commands }
}
const input = { name: '通用名单', candidates: [{ id: 'a', value: '甲', item: { project: '任意字段' } }, { id: 'b', value: '乙' }], maxWinsPerKey: 2 }
async function restore(conn, backup) {
  const prepared = prepareReliableRandomRestore(backup)
  await conn.beginTransaction()
  try { await restoreBackupReliableRandom(conn, prepared); await conn.commit() }
  catch (error) { await conn.rollback(); throw error }
}

test('reliable backup restores replay inputs, remaps ids and never rolls back newer wins or closes', async () => {
  const a = await fixture(), b = await fixture()
  try {
    const session = await a.commands.create_reliable_random_session({ requestId: 'backup-session', input })
    const first = await a.commands.draw_reliable_random({ sessionId: session.id, requestId: 'backup-draw-1' })
    const early = { reliableRandom: await loadBackupReliableRandom(a.conn) }
    await a.commands.draw_reliable_random({ sessionId: session.id, requestId: 'backup-draw-2' })
    await a.commands.close_reliable_random_session({ id: session.id })
    const complete = { reliableRandom: await loadBackupReliableRandom(a.conn) }
    await restore(a.conn, early)
    assert.equal((await a.commands.get_reliable_random_session({ id: session.id })).round, 2)
    assert.equal((await a.commands.get_reliable_random_session({ id: session.id })).closed, true)
    await b.commands.create_reliable_random_session({ requestId: 'unrelated-session', input })
    await restore(b.conn, early)
    await restore(b.conn, complete)
    await restore(b.conn, complete)
    const restored = (await b.commands.list_reliable_random_sessions()).items.find(row => row.name === input.name && row.id !== 1)
    assert.equal(restored.round, 2)
    const history = await b.commands.list_reliable_random_draws({ sessionId: restored.id })
    assert.equal(history.items.length, 2)
    const replay = await b.commands.replay_reliable_random_draw({ id: history.items[1].id })
    assert.equal(replay.verified, true)
    assert.deepEqual(replay.draw.values, first.values)
    await restore(b.conn, {})
    assert.equal((await b.commands.get_reliable_random_session({ id: restored.id })).round, 2)
    assert.equal((await b.commands.draw_reliable_random({ sessionId: restored.id, requestId: 'backup-draw-1' })).id, history.items[1].id)
  } finally { await a.conn.end(); await b.conn.end() }
})

test('reliable backup refuses corruption, missing history, state mismatch and divergent existing ledger', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'backup-validate', input })
    await commands.draw_reliable_random({ sessionId: session.id, requestId: 'validate-draw-1' })
    const backup = { reliableRandom: await loadBackupReliableRandom(conn) }
    for (const mutate of [
      data => { data.draws[0].snapshot_json += ' ' },
      data => { data.draws = [] },
      data => { data.draws[0].request_id = 'UPPERCASE-REQUEST' },
      data => { data.sessions[0].request_id = 'UPPERCASE-SESSION' },
      data => { data.sessions[0].state_json = JSON.stringify({ round: 0, missRounds: 0, winCounts: {} }) },
      data => { const snapshot = JSON.parse(data.draws[0].snapshot_json); snapshot.expectedResult.values = ['假结果']; data.draws[0].snapshot_json = JSON.stringify(snapshot); data.draws[0].snapshot_hash = reliableRandomHash(data.draws[0].snapshot_json) },
    ]) {
      const changed = structuredClone(backup); mutate(changed.reliableRandom)
      assert.throws(() => prepareReliableRandomRestore(changed))
    }
    const fork = structuredClone(backup)
    fork.reliableRandom.draws[0].request_id = 'forked-draw-request'
    await assert.rejects(restore(conn, fork), /分叉/)
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 1)
  } finally { await conn.end() }
})

test('full JSON and ZIP backups include reliable history and validate it before restoring other domains', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const commands = createReliableRandomRepository({ withConfiguredConn: handler => handler(conn) })
    const session = await commands.create_reliable_random_session({ requestId: 'integrated-backup', input })
    const draw = await commands.draw_reliable_random({ sessionId: session.id, requestId: 'integrated-draw' })
    const backup = await createBackupData(conn, { assetMode: 'base64' })
    assert.equal(backup.reliableRandom.draws.length, 1)
    const zip = await createBackupZip(conn, { includeMedia: false, createBackupData })
    assert.deepEqual((await inspectBackupZip(zip.buffer)).backup.reliableRandom, backup.reliableRandom)
    await restoreBackupData(conn, backup)
    await restoreBackupZip(conn, zip.buffer, { restoreBackupData })
    assert.equal((await commands.replay_reliable_random_draw({ id: draw.id })).verified, true)
    const malformed = structuredClone(backup)
    malformed.reliableRandom.draws = []
    const badZip = await createBackupZip({}, { includeMedia: false, createBackupData: async () => malformed })
    await assert.rejects(inspectBackupZip(badZip.buffer), /最终名额/)
    await assert.rejects(restoreBackupData(conn, malformed), /最终名额/)
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 1)
  } finally { await conn.end() }
})

test('reliable backups reject timestamps that cannot be returned by session and replay APIs', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'backup-date-session', input })
    await commands.draw_reliable_random({ sessionId: session.id, requestId: 'backup-date-draw' })
    const backup = { reliableRandom: await loadBackupReliableRandom(conn) }
    for (const table of ['sessions', 'draws']) {
      const invalid = structuredClone(backup)
      invalid.reliableRandom[table][0].created_at_ms = Number.MAX_SAFE_INTEGER
      assert.throws(() => prepareReliableRandomRestore(invalid), /时间/)
    }
  } finally { await conn.end() }
})

test('MySQL backup merge keeps newer draws after the restore transaction established an older snapshot', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_replay_${process.pid}_${Date.now()}` }
  const admin = await createMysqlConnection(config, false)
  let writer, restoring
  try {
    await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    writer = await createMysqlConnection(config)
    restoring = await createMysqlConnection(config)
    await createReliableRandomSchema(writer)
    const commands = createReliableRandomRepository({ withConfiguredConn: handler => handler(writer) })
    const session = await commands.create_reliable_random_session({ requestId: 'mysql-backup-session', input })
    const prepared = prepareReliableRandomRestore({ reliableRandom: await loadBackupReliableRandom(writer) })
    await restoring.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
    await restoring.beginTransaction()
    // 完整恢复先读取其他领域，已建立的旧快照不得用于核对随后锁定的最新抽奖会话。
    await restoring.query('SELECT COUNT(*) FROM reliable_random_draws')
    const confirmed = await commands.draw_reliable_random({ sessionId: session.id, requestId: 'mysql-draw-during-restore' })
    await restoreBackupReliableRandom(restoring, prepared)
    await restoring.commit()
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 1)
    assert.equal((await commands.replay_reliable_random_draw({ id: confirmed.id })).verified, true)
    assert.deepEqual(await commands.draw_reliable_random({ sessionId: session.id, requestId: 'mysql-draw-during-restore' }), confirmed)
  } finally {
    await restoring?.rollback()
    await writer?.end(); await restoring?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
    await admin.end()
  }
})