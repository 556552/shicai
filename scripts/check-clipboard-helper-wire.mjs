import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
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
const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
try {
  await createClipboardSchema(conn)
  await createClipboardCollectorSchema(conn)
  const context = { withConfiguredConn: (action) => action(conn), withConfiguredReadConn: (action) => action(conn) }
  const commands = { ...createClipboardCommands(context), ...createClipboardCollectorCommands(context) }
  const call = (name, payload = {}, token) => commands[name](validateCommandPayload(name, payload), { headers: { 'x-clipboard-token': token } })
  const pair = await call('create_clipboard_collector_pairing', { deviceLabel: 'Swift 协议验证', platform: 'macos' })
  const auth = await call('claim_clipboard_collector_pairing', {
    protocolVersion: 1, pairingId: pair.pairing.id, pairingCode: pair.pairingCode,
    deviceId: batch.deviceId, refreshToken: randomBytes(32).toString('base64url'), agentVersion: 'wire-test',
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
  console.log(`Swift → Node clipboard protocol passed: ${batch.captures.length} exact-byte capture(s), durable full ACK and retry.`)
} finally { await conn.end() }