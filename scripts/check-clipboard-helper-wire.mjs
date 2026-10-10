import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomBytes, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { validateCommandPayload } from '../shared/commandSchemas.mjs'
import { SqliteConnection } from '../server/db/sqlite.mjs'
import { createClipboardSchema, createClipboardCollectorSchema } from '../server/runtime/clipboard-schema.mjs'
import { captureDigest } from '../server/runtime/clipboard-collector.mjs'
import { createClipboardCollectorCommands } from '../server/domain/clipboardcollector.mjs'
import { createClipboardCommands } from '../server/domain/clipboard.mjs'

// 使用 Swift 测试实际编码的字节验证跨语言协议，不能用 JS 手写样本代替。
const fixturePath = process.argv[2] ?? process.env.CLIPBOARD_HELPER_FIXTURE_PATH ?? '/tmp/shicai-helper-wire.json'
const batch = validateCommandPayload('append_clipboard_captures', JSON.parse(await readFile(fixturePath, 'utf8')))
const driver = process.env.CLIPBOARD_HELPER_TEST_DRIVER ?? 'sqlite'
let databaseName
async function testConnection() {
  if (driver === 'sqlite') return new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  if (driver !== 'mysql') throw new Error('Clipboard protocol test driver must be sqlite or mysql')
  const mysql = (await import('mysql2/promise')).default
  const connection = await mysql.createConnection({ host: process.env.MYSQL_TEST_HOST ?? '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT ?? 3306), user: process.env.MYSQL_TEST_USER ?? 'root', password: process.env.MYSQL_TEST_PASSWORD ?? '' })
  // 仅创建并清理本次随机命名的隔离测试数据库，不连接已有业务数据库。
  databaseName = `clipboard_test_${randomUUID().replaceAll('-', '')}`
  try {
    await connection.query(`CREATE DATABASE \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    await connection.changeUser({ database: databaseName })
    return connection
  } catch (error) { await connection.end(); throw error }
}
const conn = await testConnection()
try {
  await createClipboardSchema(conn)
  await createClipboardCollectorSchema(conn)
  const context = { withConfiguredConn: (action) => action(conn), withConfiguredReadConn: (action) => action(conn) }
  const commands = { ...createClipboardCommands(context), ...createClipboardCollectorCommands(context) }
  const call = (name, payload = {}, token) => commands[name](validateCommandPayload(name, payload), { headers: { 'x-clipboard-token': token } })
  const pair = await call('create_clipboard_collector_pairing', { deviceLabel: 'Swift 协议验证', platform: 'macos' })
  const refreshToken = randomBytes(32).toString('base64url')
  const auth = await call('claim_clipboard_collector_pairing', {
    protocolVersion: 1, pairingId: pair.pairing.id, pairingCode: pair.pairingCode,
    deviceId: batch.deviceId, refreshToken, agentVersion: 'wire-test',
  })
  batch.scope = auth.scope
  const result = await call('append_clipboard_captures', batch, auth.accessToken)
  assert.equal(result.protocolVersion, 1)
  assert.equal(result.scope, auth.scope)
  assert.equal(result.deviceId, batch.deviceId)
  assert.equal(result.batchId, batch.batchId)
  assert.equal(result.outcomes.length, batch.captures.length)
  for (const capture of batch.captures) {
    const bytes = Buffer.from(capture.recordJsonBase64, 'base64')
    assert.equal(captureDigest(bytes), capture.captureHash)
    const record = JSON.parse(bytes.toString('utf8'))
    const outcome = result.outcomes.find((value) => value.eventId === capture.eventId)
    assert.deepEqual(outcome, { eventId: capture.eventId, captureHash: capture.captureHash, recordId: record.id, status: 'accepted' })
  }
  assert.deepEqual(await call('append_clipboard_captures', batch, auth.accessToken), result)
  const loaded = await call('load_clipboard_state')
  assert.equal(loaded.state.records.length, batch.captures.length)
  assert.equal(loaded.minWriteProtocolVersion, 2)
  const refreshed = await call('refresh_clipboard_collector_token', { protocolVersion: 1, deviceId: batch.deviceId, scope: auth.scope, refreshToken })
  await call('clipboard_collector_status', { protocolVersion: 1, deviceId: batch.deviceId, scope: auth.scope, agentVersion: 'wire-upgraded' }, refreshed.accessToken)
  assert.equal((await call('list_clipboard_collector_devices')).devices[0].agentVersion, 'wire-upgraded')
  assert.deepEqual(await call('append_clipboard_captures', batch, refreshed.accessToken), result)
  await call('save_clipboard_state', { clientProtocolVersion: 2, expectedScope: auth.scope, expectedRevision: loaded.revision, state: { ...loaded.state, records: [], drafts: {} } })
  const consumed = await call('append_clipboard_captures', { ...batch, batchId: randomUUID() }, refreshed.accessToken)
  assert.ok(consumed.outcomes.every((outcome) => outcome.status === 'consumed'))
  await call('revoke_clipboard_collector_device', { deviceId: batch.deviceId })
  await assert.rejects(call('append_clipboard_captures', batch, refreshed.accessToken), { code: 'CLIPBOARD_COLLECTOR_UNAUTHORIZED' })
  console.log(`Swift → Node clipboard protocol passed (${driver}): ${batch.captures.length} exact-byte capture(s), full ACK/retry, refresh/version, deletion isolation and revocation.`)
} finally {
  try { if (databaseName) await conn.query(`DROP DATABASE \`${databaseName}\``) }
  finally { await conn.end() }
}