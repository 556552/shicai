import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createClipboardSchema, createClipboardCollectorSchema, resetClipboardDataset } from './clipboard-schema.mjs'
import { createClipboardCommands } from '../domain/clipboard.mjs'
import { createClipboardCollectorCommands } from '../domain/clipboardcollector.mjs'
import { captureDigest, createClipboardCollectorRateLimiter, assertClipboardCollectorCommandWritable } from './clipboard-collector.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { runSchemaMigrations, migrationImplementationHash } from '../db/migrations.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { changeResourcesForCommand } from './change-events.mjs'

const limits = { maxRecords: 3, retentionDays: 30, maxBytes: 128 * 1024, maxRecordBytes: 64 * 1024 }
const refreshToken = 'r'.repeat(43)
async function harness(patch = {}, contextPatch = {}) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createClipboardSchema(conn)
  await createClipboardCollectorSchema(conn)
  const context = { withConfiguredConn: (handler) => handler(conn), withConfiguredReadConn: (handler) => handler(conn), clipboardLimits: limits, clipboardCollectorLimits: patch, ...contextPatch }
  const commands = { ...createClipboardCommands(context), ...createClipboardCollectorCommands(context) }
  const call = (name, payload = {}, token) => commands[name](validateCommandPayload(name, payload), { headers: { 'x-clipboard-token': token } })
  const pairing = await call('create_clipboard_collector_pairing', { deviceLabel: 'Mac', platform: 'macos' })
  const claim = { protocolVersion: 1, pairingId: pairing.pairing.id, pairingCode: pairing.pairingCode, deviceId: randomUUID(), refreshToken, agentVersion: '1.0' }
  const auth = await call('claim_clipboard_collector_pairing', claim)
  return { conn, call, auth, claim, base: { protocolVersion: 1, deviceId: auth.device.id, scope: auth.scope } }
}
function capture(base, patch = {}) {
  const eventId = randomUUID()
  const raw = Buffer.from('{\rtf1 原文*}', 'utf8')
  const capturedAt = new Date().toISOString()
  const record = {
    id: `native:${base.deviceId}:${eventId}`, contentHash: 'meaningful-hash', capturedAt, title: '原文', plainText: '原文*', html: '<b>原文*</b>', text: '原文*', sourceLabel: 'Word', sourceApp: 'com.microsoft.Word', status: 'pending', materialId: null,
    captureMode: 'native-clipboard', normalizationVersion: 0, images: [], warnings: [],
    sourceArtifact: { schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt, primaryMimeType: 'text/rtf', parts: [{ mimeType: 'text/rtf', role: 'original', encoding: 'binary', dataBase64: raw.toString('base64'), byteLength: raw.length, sha256: captureDigest(raw) }], files: [] },
    ...patch,
  }
  record.sourceArtifact.capturedAt = record.capturedAt
  const bytes = Buffer.from(JSON.stringify(record))
  return { eventId, captureHash: captureDigest(bytes), recordJsonBase64: bytes.toString('base64') }
}
const upload = (h, captures, batchId = randomUUID()) => h.call('append_clipboard_captures', { ...h.base, batchId, captures }, h.auth.accessToken)
async function save(h, loaded, state = loaded.state, version = 2) {
  return h.call('save_clipboard_state', { expectedScope: loaded.scope, expectedRevision: loaded.revision, clientProtocolVersion: version, state })
}

test('collector claim retry, scoped token refresh and revocation are durable', async () => {
  const h = await harness()
  try {
    const restarted = createClipboardCollectorCommands({ withConfiguredConn: (action) => action(h.conn), clipboardLimits: limits })
    assert.equal((await restarted.clipboard_collector_status(h.base, { headers: { 'x-clipboard-token': h.auth.accessToken } })).device.id, h.auth.device.id)
    const recovered = await h.call('claim_clipboard_collector_pairing', h.claim)
    assert.equal(recovered.device.id, h.auth.device.id)
    const listed = await h.call('list_clipboard_collector_devices')
    assert.equal(listed.devices.length, 1)
    assert.equal('refreshToken' in listed.devices[0], false)
    assert.equal('access_token_hash' in listed.devices[0], false)
    await assert.rejects(h.call('clipboard_collector_status', h.base, h.auth.accessToken), { code: 'CLIPBOARD_COLLECTOR_UNAUTHORIZED' })
    h.auth = await h.call('refresh_clipboard_collector_token', { ...h.base, refreshToken })
    assert.equal((await h.call('clipboard_collector_status', h.base, h.auth.accessToken)).device.status, 'active')
    await assert.rejects(h.call('claim_clipboard_collector_pairing', { ...h.claim, refreshToken: 's'.repeat(43) }), { code: 'CLIPBOARD_PAIRING_INVALID' })
    await h.call('revoke_clipboard_collector_device', { deviceId: h.auth.device.id })
    await assert.rejects(upload(h, [capture(h.base)]), { code: 'CLIPBOARD_COLLECTOR_UNAUTHORIZED' })
    await assert.rejects(h.call('refresh_clipboard_collector_token', { ...h.base, refreshToken }), { code: 'CLIPBOARD_COLLECTOR_UNAUTHORIZED' })
  } finally { await h.conn.end() }
})

test('append preserves web edits and original binary; stale full snapshots cannot overwrite new capture', async () => {
  const h = await harness()
  try {
    const loaded = await h.call('load_clipboard_state')
    loaded.state.preferences.lockedGroupId = 9
    loaded.state.session.open = true
    await save(h, loaded)
    const before = await h.call('load_clipboard_state')
    const item = capture(h.base)
    const result = await upload(h, [item])
    assert.equal(result.outcomes.length, 1)
    assert.deepEqual(result.outcomes[0], { eventId: item.eventId, captureHash: item.captureHash, recordId: `native:${h.base.deviceId}:${item.eventId}`, status: 'accepted' })
    const after = await h.call('load_clipboard_state')
    assert.equal(after.state.preferences.lockedGroupId, 9)
    assert.equal(after.state.session.open, true)
    assert.equal(after.state.records[0].sourceArtifact.parts[0].encoding, 'binary')
    assert.equal(after.minWriteProtocolVersion, 2)
    assert.equal((await save(h, before)).conflict, true)
    await assert.rejects(save(h, after, after.state, 1), { code: 'CLIPBOARD_CLIENT_UPGRADE_REQUIRED' })
    const edited = structuredClone(after.state)
    edited.records[0].text = '整理后'
    edited.records[0].normalizationVersion = 1
    await save(h, after, edited)
    const current = await h.call('load_clipboard_state')
    current.state.records[0].sourceArtifact.parts[0] = { ...current.state.records[0].sourceArtifact.parts[0], dataBase64: 'eA==', byteLength: 1, sha256: captureDigest(Buffer.from('x')) }
    await assert.rejects(save(h, current), { code: 'CLIPBOARD_ORIGINAL_IMMUTABLE' })
  } finally { await h.conn.end() }
})

test('lost ACK replays before mutable quota checks; cleanup leaves a tombstone and blocks native resurrection', async () => {
  const h = await harness()
  try {
    const item = capture(h.base)
    const batchId = randomUUID()
    const accepted = await upload(h, [item], batchId)
    assert.deepEqual(await upload(h, [item], batchId), accepted)
    assert.equal((await upload(h, [item])).outcomes[0].status, 'duplicate')
    const loaded = await h.call('load_clipboard_state')
    const removed = { ...loaded.state, records: [] }
    await save(h, loaded, removed)
    assert.equal((await upload(h, [item])).outcomes[0].status, 'consumed')
    assert.deepEqual(await upload(h, [item], batchId), accepted)
    assert.equal((await h.call('load_clipboard_state')).state.records.length, 0)
    const empty = await h.call('load_clipboard_state')
    await assert.rejects(save(h, empty, loaded.state), { code: 'CLIPBOARD_CAPTURE_CONSUMED' })
    const modified = capture(h.base)
    await assert.rejects(upload(h, [modified], batchId), { code: 'CLIPBOARD_BATCH_ID_CONFLICT' })
    const changed = JSON.parse(Buffer.from(item.recordJsonBase64, 'base64'))
    changed.plainText = '不同原文'
    const bytes = Buffer.from(JSON.stringify(changed))
    await assert.rejects(upload(h, [{ ...item, captureHash: captureDigest(bytes), recordJsonBase64: bytes.toString('base64') }]), { code: 'CLIPBOARD_CAPTURE_ID_CONFLICT' })
  } finally { await h.conn.end() }
})

test('quota failures and invalid hashes are all-or-none; accepted receipts survive later full history', async () => {
  const h = await harness()
  try {
    const first = capture(h.base)
    const batchId = randomUUID()
    const accepted = await upload(h, [first], batchId)
    await upload(h, [capture(h.base), capture(h.base)])
    await assert.rejects(upload(h, [capture(h.base)]), { code: 'CLIPBOARD_WORKSPACE_FULL' })
    assert.deepEqual(await upload(h, [first], batchId), accepted)
    assert.equal((await h.call('load_clipboard_state')).state.records.length, 3)
    const bad = capture(h.base)
    await assert.rejects(upload(h, [{ ...bad, captureHash: '0'.repeat(64) }]), { code: 'CLIPBOARD_HASH_MISMATCH' })
    const tooLarge = capture(h.base, { plainText: 'x'.repeat(70000) })
    await assert.rejects(upload(h, [tooLarge]), { code: 'CLIPBOARD_RECORD_TOO_LARGE' })
    const [[receipts]] = await h.conn.query('SELECT COUNT(*) AS total FROM clipboard_ingest_receipts')
    assert.equal(Number(receipts.total), 2)
  } finally { await h.conn.end() }
})

test('dataset reset rejects old queue even if batch receipt existed; expired unknown events cannot reappear', async () => {
  const h = await harness()
  try {
    const item = capture(h.base)
    const batchId = randomUUID()
    await upload(h, [item], batchId)
    await resetClipboardDataset(h.conn)
    await assert.rejects(upload(h, [item], batchId), { code: 'CLIPBOARD_SCOPE_CHANGED' })
    await assert.rejects(h.call('refresh_clipboard_collector_token', { ...h.base, refreshToken }), { code: 'CLIPBOARD_SCOPE_CHANGED' })
    assert.equal((await h.call('load_clipboard_state')).state.records.length, 0)
  } finally { await h.conn.end() }
  const fresh = await harness()
  try {
    await assert.rejects(upload(fresh, [capture(fresh.base, { capturedAt: new Date(Date.now() - 31 * 86400000).toISOString() })]), { code: 'CLIPBOARD_CAPTURE_EXPIRED' })
    await assert.rejects(upload(fresh, [capture(fresh.base, { capturedAt: new Date(Date.now() + 3600000).toISOString() })]), { code: 'CLIPBOARD_CAPTURE_CLOCK_INVALID' })
    assert.equal((await fresh.call('load_clipboard_state')).revision, 0)
  } finally { await fresh.conn.end() }
})

test('public collector limiter is bounded and independent of browser commands', () => {
  const limiter = createClipboardCollectorRateLimiter({ limit: 1 })
  limiter.check('load_clipboard_state', 'same')
  limiter.check('claim_clipboard_collector_pairing', 'same')
  assert.throws(() => limiter.check('claim_clipboard_collector_pairing', 'same'), { code: 'CLIPBOARD_COLLECTOR_RATE_LIMITED' })
})

test('new collector migration upgrades an existing v77 workspace without replacing state', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    // 此夹具只验证剪贴板从 v77 到 v78 的升级，不混入后续其他业务迁移。
    const clipboardMigrations = SCHEMA_MIGRATIONS.filter((migration) => migration.version >= 77 && migration.version <= 78)
    assert.deepEqual(clipboardMigrations.map((migration) => migration.version), [77, 78])
    assert.equal(migrationImplementationHash(clipboardMigrations[0].up), clipboardMigrations[0].implementationHash)
    await runSchemaMigrations(conn, clipboardMigrations.slice(0, 1))
    await conn.execute('UPDATE clipboard_states SET revision = 9, state_json = ? WHERE id = 1', ['{"schemaVersion":1,"preserved":"existing"}'])
    const [[before]] = await conn.execute('SELECT * FROM clipboard_states WHERE id = 1')
    await runSchemaMigrations(conn, clipboardMigrations)
    await runSchemaMigrations(conn, clipboardMigrations)
    const [[after]] = await conn.execute('SELECT * FROM clipboard_states WHERE id = 1')
    assert.equal(after.scope_uid, before.scope_uid)
    assert.equal(after.state_json, before.state_json)
    assert.equal(Number(after.revision), 9)
    for (const table of ['clipboard_collector_devices', 'clipboard_collector_pairings', 'clipboard_capture_events', 'clipboard_ingest_receipts']) {
      const [[count]] = await conn.execute(`SELECT COUNT(*) AS total FROM ${table}`)
      assert.equal(Number(count.total), 0)
    }
  } finally { await conn.end() }
})

test('static capture and original-byte validation fail before acquiring a write lease', async () => {
  const h = await harness()
  try {
    let writes = 0
    const context = { withConfiguredConn: (action) => { writes += 1; return action(h.conn) }, withConfiguredReadConn: (action) => action(h.conn), clipboardLimits: limits }
    const collector = createClipboardCollectorCommands(context)
    const bad = capture(h.base)
    await assert.rejects(collector.append_clipboard_captures({ ...h.base, batchId: randomUUID(), captures: [capture(h.base), { ...bad, captureHash: '0'.repeat(64) }] }, { headers: { 'x-clipboard-token': h.auth.accessToken } }), { code: 'CLIPBOARD_HASH_MISMATCH' })
    assert.equal(writes, 0)
    assert.equal((await h.call('load_clipboard_state')).revision, 0)
    const original = await upload(h, [capture(h.base)])
    assert.equal(original.revision, 1)
    const loaded = await h.call('load_clipboard_state')
    const corrupt = structuredClone(loaded.state)
    corrupt.records[0].sourceArtifact.parts.push({ ...corrupt.records[0].sourceArtifact.parts[0], sha256: '0'.repeat(64) })
    const web = createClipboardCommands(context)
    await assert.rejects(web.save_clipboard_state({ expectedScope: loaded.scope, expectedRevision: loaded.revision, clientProtocolVersion: 2, state: corrupt }), /完整性校验失败/)
    assert.equal(writes, 0)
  } finally { await h.conn.end() }
})

test('original enrichment is append-only; code-safe body editing and explicit recovery copies remain possible', async () => {
  const h = await harness()
  try {
    await upload(h, [capture(h.base)])
    const loaded = await h.call('load_clipboard_state')
    const enriched = structuredClone(loaded.state)
    const bytes = Buffer.from('<p>网页原文*</p>', 'utf16le')
    const appended = { mimeType: 'text/html', role: 'original', encoding: 'utf-16le-code-units', dataBase64: bytes.toString('base64'), byteLength: bytes.length, sha256: captureDigest(bytes) }
    enriched.records[0].sourceArtifact.parts.push(appended)
    enriched.records[0].text = '```swift\nlet value = a * b\n```'
    const saved = await save(h, loaded, enriched)
    assert.equal(saved.state.records[0].sourceArtifact.parts.length, 2)
    const stable = await h.call('load_clipboard_state')
    for (const mutation of [
      (record) => record.sourceArtifact.parts.reverse(),
      (record) => record.sourceArtifact.parts.shift(),
      (record) => { record.sourceArtifact.primaryMimeType = 'text/plain' },
      (record) => { record.captureMeta.eventId = randomUUID() },
    ]) {
      const changed = structuredClone(stable.state)
      mutation(changed.records[0])
      await assert.rejects(save(h, stable, changed), { code: 'CLIPBOARD_ORIGINAL_IMMUTABLE' })
    }
    const recovery = structuredClone(stable.state)
    const copy = { ...recovery.records[0], id: `copy:${randomUUID()}` }
    delete copy.captureMeta
    recovery.records = [copy]
    assert.equal((await save(h, stable, recovery)).state.records[0].id, copy.id)
  } finally { await h.conn.end() }
})

test('future stored state and source versions cannot be downgraded by web save or collector append', async () => {
  const h = await harness()
  try {
    await upload(h, [capture(h.base)])
    const known = await h.call('load_clipboard_state')
    for (const change of [(state) => { state.schemaVersion = 2 }, (state) => { state.records[0].sourceArtifact.schemaVersion = 3 }, (state) => { state.records[0].normalizationVersion = 3 }]) {
      const future = structuredClone(known.state)
      change(future)
      const json = JSON.stringify(future)
      await h.conn.execute('UPDATE clipboard_states SET state_json = ? WHERE id = 1', [json])
      await assert.rejects(save(h, known, known.state), { code: 'CLIPBOARD_STATE_UPGRADE_REQUIRED' })
      await assert.rejects(upload(h, [capture(h.base)]), { code: 'CLIPBOARD_STATE_UPGRADE_REQUIRED' })
      const [[row]] = await h.conn.execute('SELECT revision, state_json FROM clipboard_states WHERE id = 1')
      assert.equal(row.state_json, json)
      assert.equal(Number(row.revision), known.revision)
    }
  } finally { await h.conn.end() }
})

test('collector summary reads avoid loading the full clipboard state', async () => {
  const h = await harness()
  try {
    const queries = []
    const execute = h.conn.execute.bind(h.conn)
    h.conn.execute = async (sql, params) => { queries.push(sql); return execute(sql, params) }
    const status = await h.call('clipboard_collector_status', h.base, h.auth.accessToken)
    assert.equal(status.scope, h.base.scope)
    const workspaceQueries = queries.filter((sql) => /SELECT .* FROM clipboard_states WHERE id = 1/.test(sql))
    assert.equal(workspaceQueries.length, 1)
    assert.doesNotMatch(workspaceQueries[0], /state_json/)
    queries.length = 0
    await upload(h, [capture(h.base)])
    const uploadQueries = queries.filter((sql) => /SELECT .* FROM clipboard_states WHERE id = 1/.test(sql))
    assert.ok(uploadQueries.some((sql) => /state_json/.test(sql)))
    assert.ok(uploadQueries.some((sql) => !/state_json/.test(sql)))
  } finally { await h.conn.end() }
})

test('heartbeat throttles device-only writes and respects administrator readonly state', async () => {
  let readOnly = false
  const h = await harness({}, { accessReadOnly: () => readOnly })
  try {
    const old = Date.now() - 120000
    await h.conn.execute('UPDATE clipboard_collector_devices SET last_seen_at_ms = ? WHERE id = ?', [old, h.base.deviceId])
    const result = await h.call('clipboard_collector_status', h.base, h.auth.accessToken)
    assert.ok(Date.parse(result.device.lastSeenAt) > old)
    assert.equal(result.revision, 0)
    const stable = result.device.lastSeenAt
    assert.equal((await h.call('clipboard_collector_status', h.base, h.auth.accessToken)).device.lastSeenAt, stable)
    readOnly = true
    await h.conn.execute('UPDATE clipboard_collector_devices SET last_seen_at_ms = ? WHERE id = ?', [old, h.base.deviceId])
    assert.equal(Date.parse((await h.call('clipboard_collector_status', h.base, h.auth.accessToken)).device.lastSeenAt), old)
    assertClipboardCollectorCommandWritable('clipboard_collector_status', true)
    for (const command of ['claim_clipboard_collector_pairing', 'refresh_clipboard_collector_token', 'append_clipboard_captures']) assert.throws(() => assertClipboardCollectorCommandWritable(command, true), { code: 'CLIPBOARD_COLLECTOR_READ_ONLY' })
  } finally { await h.conn.end() }
})

test('authenticated heartbeat refreshes installed version without clipboard revision or legacy downgrade', async () => {
  let readOnly = false
  const h = await harness({}, { accessReadOnly: () => readOnly })
  try {
    assert.deepEqual(validateCommandPayload('clipboard_collector_status', h.base), h.base)
    assert.throws(() => validateCommandPayload('clipboard_collector_status', { ...h.base, agentVersion: 'x'.repeat(81) }), /助手版本/)
    assert.throws(() => validateCommandPayload('clipboard_collector_status', { ...h.base, agentVersion: '' }), /助手版本/)
    const upgraded = await h.call('clipboard_collector_status', { ...h.base, agentVersion: '2.0' }, h.auth.accessToken)
    assert.equal(upgraded.device.agentVersion, '2.0')
    assert.equal(upgraded.revision, 0)
    assert.equal((await h.call('list_clipboard_collector_devices')).devices[0].agentVersion, '2.0')
    const stable = upgraded.device.lastSeenAt
    assert.equal((await h.call('clipboard_collector_status', { ...h.base, agentVersion: '2.0' }, h.auth.accessToken)).device.lastSeenAt, stable)
    await h.conn.execute('UPDATE clipboard_collector_devices SET last_seen_at_ms = ? WHERE id = ?', [Date.now() - 120000, h.base.deviceId])
    assert.equal((await h.call('clipboard_collector_status', h.base, h.auth.accessToken)).device.agentVersion, '2.0')
    readOnly = true
    assert.equal((await h.call('clipboard_collector_status', { ...h.base, agentVersion: '3.0' }, h.auth.accessToken)).device.agentVersion, '2.0')
    await assert.rejects(h.call('clipboard_collector_status', { ...h.base, agentVersion: '4.0' }, 'invalid-token'), { code: 'CLIPBOARD_COLLECTOR_UNAUTHORIZED' })
    assert.equal((await h.call('list_clipboard_collector_devices')).devices[0].agentVersion, '2.0')
    assert.equal((await h.call('load_clipboard_state')).revision, 0)
  } finally { await h.conn.end() }
})

test('ledger retention always exceeds upload lifetime, including unset or invalid environment defaults', async () => {
  const run = promisify(execFile)
  for (const receiptDays of ['', 'invalid', '90']) {
    const { stdout } = await run(process.execPath, ['--input-type=module', '-e', "import { CLIPBOARD_COLLECTOR_LIMITS as limits } from './server/runtime/clipboard-collector.mjs'; console.log(JSON.stringify(limits))"], { cwd: process.cwd(), env: { ...process.env, CLIPBOARD_COLLECTOR_QUEUE_DAYS: '365', CLIPBOARD_COLLECTOR_RECEIPT_DAYS: receiptDays } })
    const values = JSON.parse(stdout)
    assert.equal(values.maxQueueAgeDays, 365)
    assert.equal(values.receiptRetentionDays, 366)
  }
  const h = await harness({ maxQueueAgeDays: 365, receiptRetentionDays: 1 })
  try {
    await upload(h, [capture(h.base)])
    await h.conn.execute('UPDATE clipboard_capture_events SET received_at_ms = ?', [Date.now() - 90 * 86400000])
    await upload(h, [capture(h.base)])
    const [[count]] = await h.conn.execute('SELECT COUNT(*) AS total FROM clipboard_capture_events')
    assert.equal(Number(count.total), 2)
  } finally { await h.conn.end() }
})


test('collector writes invalidate clipboard while heartbeat and device reads stay quiet', () => {
  for (const command of ['append_clipboard_captures', 'claim_clipboard_collector_pairing', 'create_clipboard_collector_pairing', 'revoke_clipboard_collector_device']) assert.deepEqual(changeResourcesForCommand(command).map((resource) => resource.name), ['clipboard', 'analytics'])
  for (const command of ['clipboard_collector_status', 'list_clipboard_collector_devices']) assert.deepEqual(changeResourcesForCommand(command), [])
})

test('known events acknowledge new batches after lowered quotas or upload lifetime without resurrecting history', async () => {
  const h = await harness()
  try {
    const items = [capture(h.base), capture(h.base, { capturedAt: new Date(Date.now() - 2 * 86400000).toISOString() })]
    await upload(h, items)
    const before = await h.call('load_clipboard_state')
    const collector = createClipboardCollectorCommands({ withConfiguredConn: (action) => action(h.conn), clipboardLimits: { ...limits, maxRecords: 1 }, clipboardCollectorLimits: { maxQueueAgeDays: 1 } })
    const retry = (captures) => collector.append_clipboard_captures(validateCommandPayload('append_clipboard_captures', { ...h.base, batchId: randomUUID(), captures }), { headers: { 'x-clipboard-token': h.auth.accessToken } })
    assert.equal((await retry([items[0]])).outcomes[0].status, 'duplicate')
    assert.equal((await retry([items[1]])).outcomes[0].status, 'duplicate')
    assert.equal((await h.call('load_clipboard_state')).revision, before.revision)
    assert.equal((await h.call('load_clipboard_state')).state.records.length, 2)
    await assert.rejects(retry([capture(h.base)]), { code: 'CLIPBOARD_WORKSPACE_FULL' })
    await assert.rejects(retry([capture(h.base, { capturedAt: new Date(Date.now() - 2 * 86400000).toISOString() })]), { code: 'CLIPBOARD_CAPTURE_EXPIRED' })
    await save(h, before, { ...before.state, records: [] })
    assert.ok((await retry(items)).outcomes.every((outcome) => outcome.status === 'consumed'))
    assert.equal((await h.call('load_clipboard_state')).state.records.length, 0)
  } finally { await h.conn.end() }
})

test('durable receipts and known events survive smaller batch and record limits while new uploads remain bounded', async () => {
  const h = await harness()
  try {
    const captures = [capture(h.base), capture(h.base)]
    const batchId = randomUUID()
    const accepted = await upload(h, captures, batchId)
    const collector = createClipboardCollectorCommands({ withConfiguredConn: (action) => action(h.conn), clipboardLimits: { ...limits, maxRecordBytes: 1 }, clipboardCollectorLimits: { maxBatchRecords: 1, maxBatchBytes: 1 } })
    const retry = (items, id = randomUUID()) => collector.append_clipboard_captures(validateCommandPayload('append_clipboard_captures', { ...h.base, batchId: id, captures: items }), { headers: { 'x-clipboard-token': h.auth.accessToken } })
    assert.deepEqual(await retry(captures, batchId), accepted)
    const duplicates = await retry(captures)
    assert.ok(duplicates.outcomes.every((outcome) => outcome.status === 'duplicate'))
    assert.equal(duplicates.revision, accepted.revision)
    await assert.rejects(retry([capture(h.base)]), { code: 'CLIPBOARD_BATCH_TOO_LARGE' })
    const corrupted = { ...captures[0], recordJsonBase64: Buffer.from('corrupt').toString('base64') }
    await assert.rejects(retry([corrupted]), { code: 'CLIPBOARD_HASH_MISMATCH' })
    assert.equal((await h.call('load_clipboard_state')).revision, accepted.revision)
  } finally { await h.conn.end() }
})

test('native normalization v2 is readable, appendable and guarded from older web writers', async () => {
  const h = await harness()
  try {
    await upload(h, [capture(h.base)])
    const loaded = await h.call('load_clipboard_state')
    const normalized = structuredClone(loaded.state)
    normalized.records[0].normalizationVersion = 2
    normalized.records[0].text = '完整的多项目正文'
    const saved = await save(h, loaded, normalized, 3)
    assert.equal(saved.minWriteProtocolVersion, 3)
    const legacy = structuredClone(saved.state)
    legacy.records[0].normalizationVersion = 1
    await assert.rejects(save(h, saved, legacy, 2), { code: 'CLIPBOARD_CLIENT_UPGRADE_REQUIRED' })
    await upload(h, [capture(h.base)])
    const refreshed = await h.call('load_clipboard_state')
    assert.equal(refreshed.state.records.find((record) => record.id === normalized.records[0].id).text, '完整的多项目正文')
    assert.equal(refreshed.minWriteProtocolVersion, 3)
  } finally { await h.conn.end() }
})

test('pending source records accept append-only recovered images without changing existing media', async () => {
  const h = await harness()
  try {
    const image = (name, data) => ({ fileName: name, mimeType: 'image/png', dataBase64: Buffer.from(data).toString('base64') })
    await upload(h, [capture(h.base, { images: [image('first.png', 'first')] })])
    const loaded = await h.call('load_clipboard_state')
    const recovered = structuredClone(loaded.state)
    recovered.records[0].images.push(image('recovered.png', 'second'))
    const saved = await save(h, loaded, recovered)
    assert.equal(saved.state.records[0].images.length, 2)
    for (const mutate of [
      (record) => record.images.reverse(),
      (record) => record.images.shift(),
      (record) => { record.images[0].dataBase64 = Buffer.from('changed').toString('base64') },
      (record) => { record.images[0].fileName = 'renamed.png' },
      (record) => { record.status = 'saved'; record.images.push(image('late.png', 'late')) },
    ]) {
      const changed = structuredClone(saved.state)
      mutate(changed.records[0])
      await assert.rejects(save(h, saved, changed), { code: 'CLIPBOARD_ORIGINAL_IMMUTABLE' })
    }
    const marked = structuredClone(saved.state)
    marked.records[0].status = 'saved'
    const completed = await save(h, saved, marked)
    const late = structuredClone(completed.state)
    late.records[0].images.push(image('late.png', 'late'))
    await assert.rejects(save(h, completed, late), { code: 'CLIPBOARD_ORIGINAL_IMMUTABLE' })
  } finally { await h.conn.end() }
})