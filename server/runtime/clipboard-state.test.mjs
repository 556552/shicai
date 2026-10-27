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

test('draft patch uses CAS, keeps originals, returns compact ack and falls back to full snapshot when retention changes', async () => {
  const { conn, repository } = await harness()
  try {
    const first = await repository.load_clipboard_state()
    assert.equal(first.draftPatchVersion, 1)
    const state = emptyClipboardState(limits)
    state.records = [record('first')]
    state.drafts.first = { title: 'before', text: 'old', tags: [] }
    state.session.selectedIds = ['first']
    const saved = await repository.save_clipboard_state({ expectedScope: first.scope, expectedRevision: first.revision, state })
    const request = validateCommandPayload('save_clipboard_state', {
      clientProtocolVersion: 3, expectedScope: first.scope, expectedRevision: saved.revision,
      draftPatch: { version: 1, drafts: { first: { title: 'after', text: 'new', tags: [] } }, removedDraftIds: [], session: state.session },
    })
    const result = await repository.save_clipboard_state(request)
    assert.equal(result.conflict, false)
    assert.equal(result.draftPatch.version, 1)
    assert.equal(result.state, undefined)
    assert.equal(result.draftPatch.drafts.first.text, 'new')
    const current = await repository.load_clipboard_state()
    assert.equal(current.state.records[0].plainText, state.records[0].plainText)
    assert.equal(current.state.drafts.first.text, 'new')
    const stale = await repository.save_clipboard_state(request)
    assert.equal(stale.conflict, true)
    assert.equal(stale.state.drafts.first.text, 'new')
    assert.equal(stale.revision, current.revision)
    const bad = { ...request, expectedRevision: current.revision, draftPatch: { ...request.draftPatch, drafts: { missing: { title: '', text: '', tags: [] } } } }
    await assert.rejects(repository.save_clipboard_state(bad), /记录不存在/)
    assert.equal((await repository.load_clipboard_state()).revision, current.revision)
    const aged = emptyClipboardState(limits)
    aged.records = [record('expired', { status: 'saved', capturedAt: new Date(Date.now() - 60 * 86400000).toISOString() }), record('pending')]
    await conn.execute('UPDATE clipboard_states SET state_json = ? WHERE id = 1', [JSON.stringify(aged)])
    const pruned = await repository.save_clipboard_state({ expectedScope: current.scope, expectedRevision: current.revision, clientProtocolVersion: 3,
      draftPatch: { version: 1, drafts: {}, removedDraftIds: [], session: aged.session } })
    assert.deepEqual(pruned.state.records.map((item) => item.id), ['pending'])
  } finally { await conn.end() }
})

test('draft patch remains equivalent to full saves over varied edits and retains CAS across the pre-read race', async () => {
  for (let index = 0; index < 24; index += 1) {
    const a = await harness(), b = await harness()
    try {
      const initialA = await a.repository.load_clipboard_state(), initialB = await b.repository.load_clipboard_state()
      const base = emptyClipboardState(limits)
      base.records = [record('a'), record('b')]
      base.drafts = { a: { title: 'a', text: '旧稿', tags: [] }, b: { title: 'b', text: '保留', tags: [] } }
      const payload = (initial) => ({ expectedScope: initial.scope, expectedRevision: initial.revision, clientProtocolVersion: 3, state: base })
      const beforeA = await a.repository.save_clipboard_state(payload(initialA)), beforeB = await b.repository.save_clipboard_state(payload(initialB))
      const edited = { ...beforeA.state, drafts: { ...beforeA.state.drafts }, session: { ...beforeA.state.session, selectedIds: index % 2 ? ['a'] : ['b'] } }
      if (index % 3 === 0) delete edited.drafts.b
      edited.drafts.a = { ...edited.drafts.a, title: `标题 ${index}`, text: `新稿 ${index}😀`, tags: ['标签'] }
      const patch = { version: 1, drafts: { a: edited.drafts.a }, removedDraftIds: index % 3 === 0 ? ['b'] : [], session: edited.session }
      const full = await a.repository.save_clipboard_state({ expectedScope: beforeA.scope, expectedRevision: beforeA.revision, clientProtocolVersion: 3, state: edited })
      const partial = await b.repository.save_clipboard_state(validateCommandPayload('save_clipboard_state', { expectedScope: beforeB.scope, expectedRevision: beforeB.revision, clientProtocolVersion: 3, draftPatch: patch }))
      assert.equal(partial.conflict, false)
      assert.deepEqual((await b.repository.load_clipboard_state()).state, JSON.parse(JSON.stringify(full.state)))
      if (index === 0) {
        const execute = b.conn.execute.bind(b.conn)
        let changed = false
        b.conn.execute = async (sql, params) => {
          const result = await execute(sql, params)
          if (!changed && sql === 'SELECT revision, scope_uid, state_json FROM clipboard_states WHERE id = 1') {
            changed = true
            await execute('UPDATE clipboard_states SET revision = revision + 1 WHERE id = 1')
          }
          return result
        }
        const raced = await b.repository.save_clipboard_state(validateCommandPayload('save_clipboard_state', { expectedScope: beforeB.scope, expectedRevision: partial.revision, clientProtocolVersion: 3, draftPatch: patch }))
        assert.equal(raced.conflict, true)
        assert.equal(raced.revision, partial.revision + 1)
      }
    } finally { await a.conn.end(); await b.conn.end() }
  }
})