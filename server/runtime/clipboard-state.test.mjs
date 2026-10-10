import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createClipboardSchema, createClipboardCollectorSchema, resetClipboardDataset } from './clipboard-schema.mjs'
import { createClipboardRepository, emptyClipboardState, pruneClipboardHistory } from '../domain/clipboard.repository.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'

const limits = { maxRecords: 3, retentionDays: 30, maxBytes: 128 * 1024, maxRecordBytes: 64 * 1024 }
function record(id, patch = {}) {
  return { id, contentHash: `hash-${id}`, capturedAt: new Date().toISOString(), title: id, plainText: '  **原文**\r\n', text: '**原文**', sourceLabel: '剪贴板', status: 'pending', materialId: null, images: [], ...patch }
}

async function harness() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createClipboardSchema(conn)
  await createClipboardCollectorSchema(conn)
  const repository = createClipboardRepository({ withConfiguredConn: (handler) => handler(conn), clipboardLimits: limits })
  return { conn, repository }
}

test('clipboard saves exact original/image data, rejects stale writes and summaries avoid large JSON', async () => {
  const { conn, repository } = await harness()
  try {
    const initial = await repository.load_clipboard_state()
    const state = emptyClipboardState(limits)
    state.records = [record('first', { images: [{ fileName: '图.png', mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' }] })]
    state.drafts.first = { title: '编辑标题', text: '已编辑正文', tags: ['AI'], customFields: { note: '值' }, saveStatus: 'failed', error: '重试' }
    state.session.selectedIds = ['first']
    state.preferences.lockedGroupId = 8
    state.preferences.captureEnabled = true
    const payload = validateCommandPayload('save_clipboard_state', { expectedScope: initial.scope, expectedRevision: initial.revision, state })
    const saved = await repository.save_clipboard_state(payload)
    assert.equal(saved.revision, 1)
    assert.equal(saved.state.records[0].plainText, '  **原文**\r\n')
    assert.equal(saved.state.records[0].images[0].dataBase64, 'iVBORw0KGgo=')
    assert.equal(saved.state.drafts.first.text, '已编辑正文')
    const staleState = structuredClone(state)
    staleState.preferences.lockedGroupId = 9
    const stale = await repository.save_clipboard_state({ ...payload, state: staleState })
    assert.equal(stale.conflict, true)
    assert.equal(stale.state.preferences.lockedGroupId, 8)
    assert.equal(stale.revision, 1)
    const sql = []
    const execute = conn.execute.bind(conn)
    conn.execute = async (...args) => { sql.push(args[0]); return execute(...args) }
    const summary = await repository.load_clipboard_state({ summaryOnly: true })
    assert.deepEqual(summary, { revision: 1, scope: initial.scope, pendingCount: 1, captureEnabled: true })
    assert.equal(sql.length, 1)
    assert.doesNotMatch(sql[0], /state_json/)
  } finally { await conn.end() }
})

test('dataset reset invalidates old scope even when revision zero matches', async () => {
  const { conn, repository } = await harness()
  try {
    const first = await repository.load_clipboard_state()
    await conn.execute('INSERT INTO material_batch_receipts (request_id, request_hash, result_json) VALUES (?, ?, ?)', ['old-request', 'old-hash', '{}'])
    await resetClipboardDataset(conn)
    const [[remaining]] = await conn.query('SELECT COUNT(*) AS total FROM material_batch_receipts')
    assert.equal(Number(remaining.total), 0)
    const result = await repository.save_clipboard_state({ expectedRevision: 0, expectedScope: first.scope, state: emptyClipboardState(limits) })
    assert.equal(result.conflict, true)
    assert.notEqual(result.scope, first.scope)
    assert.equal(result.revision, 0)
    assert.throws(() => validateCommandPayload('save_clipboard_state', { expectedRevision: 0, state: result.state }), /工作区标识/)
  } finally { await conn.end() }
})

test('clipboard rejects excessive records, total capacity and invalid images without changing revision', async () => {
  const { conn, repository } = await harness()
  try {
    const initial = await repository.load_clipboard_state()
    const state = emptyClipboardState(limits)
    const save = () => repository.save_clipboard_state({ expectedScope: initial.scope, expectedRevision: 0, state })
    state.records = ['a', 'b', 'c', 'd'].map((id) => record(id))
    await assert.rejects(save(), /数量已达上限/)
    state.records = [record('long', { plainText: '长'.repeat(23000) })]
    await assert.rejects(save(), /单条剪贴板内容过大/)
    state.records = [record('a', { plainText: '长'.repeat(15000) }), record('b', { plainText: '长'.repeat(15000) }), record('c', { plainText: '长'.repeat(15000) })]
    await assert.rejects(save(), /历史容量已达上限/)
    state.records = [record('bad', { images: [{ fileName: 'x.png', mimeType: 'image/png', dataBase64: 'not base64!' }] })]
    assert.throws(() => validateCommandPayload('save_clipboard_state', { expectedScope: initial.scope, expectedRevision: 0, state }), /内容不正确/)
    assert.equal((await repository.load_clipboard_state()).revision, 0)
  } finally { await conn.end() }
})

test('retention removes processed history while protecting selected and unsaved content', () => {
  const state = emptyClipboardState(limits)
  const old = new Date(Date.now() - 60 * 86400000).toISOString()
  state.records = [record('expired', { capturedAt: old, status: 'saved' }), record('selected', { capturedAt: old, status: 'ignored' }), record('pending', { capturedAt: old })]
  state.session.selectedIds = ['selected']
  state.drafts = { expired: { saveStatus: 'saved' }, pending: { saveStatus: 'failed' } }
  state.records.push(record('ignored-clean', { capturedAt: old, status: 'ignored' }))
  state.drafts['ignored-clean'] = { title: 'ignored-clean', text: '**原文**', tags: [], saveStatus: 'draft' }
  const pruned = pruneClipboardHistory(state, limits)
  assert.deepEqual(pruned.records.map((item) => item.id), ['selected', 'pending'])
  assert.equal(pruned.drafts.expired, undefined)
  const limited = emptyClipboardState(limits)
  limited.preferences.maxRecords = 2
  limited.records = [record('old', { status: 'saved', capturedAt: new Date(Date.now() - 1000).toISOString() }), record('recent', { status: 'ignored' }), record('active')]
  assert.deepEqual(pruneClipboardHistory(limited, limits).records.map((item) => item.id), ['recent', 'active'])
})