import { Worker } from 'node:worker_threads'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { validateServerCommandPayload } from './command-payload-validation.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createPersonalKnowledgeRepository } from '../domain/personalknowledge.repository.mjs'

const entry = (id, body = '知识正文') => ({ id: `custom:${id}`, body, title: '标题', category: '实践', summary: '摘要', sourceLabel: '', sourceUrl: '', tags: ['标签'], createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' })
function fixture(entries) {
  let row = { revision: '11111111-1111-1111-1111-111111111111', entries_json: JSON.stringify(entries), updated_at: '2026-11-01 00:00:00' }
  let leased = false
  const reads = []
  const conn = { driver: 'sqlite', beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {},
    async execute(sql, params) {
      if (/INSERT INTO personal_knowledge/.test(sql)) { row = { ...row, revision: params[1], entries_json: params[2] }; return [{ affectedRows: 1 }] }
      reads.push(sql)
      return [[{ ...row }]]
    },
  }
  return { reads, get leased() { return leased }, get row() { return row }, repository: createPersonalKnowledgeRepository({ withConfiguredConn: async (handler) => {
    leased = true
    try { return await handler(conn) } finally { leased = false }
  } }) }
}

test('knowledge save validates the old snapshot once and compares only the locked revision', async () => {
  const entries = [entry('one')]
  const f = fixture(entries)
  const saved = await f.repository.save_personal_knowledge({ kind: 'ai', expectedRevision: f.row.revision, entries })
  assert.deepEqual(saved.entries, entries)
  assert.equal(f.reads.filter((sql) => /entries_json/.test(sql)).length, 1)
  assert.match(f.reads[1], /FOR UPDATE$/)
  assert.equal(JSON.parse(f.row.entries_json)[0].body, entries[0].body)
})

test('large knowledge reads yield after releasing the database lease', async () => {
  const entries = Array.from({ length: 100 }, (_, index) => entry(index, '中'.repeat(80_000)))
  const f = fixture(entries)
  let ticks = 0
  let leasedTicks = 0
  const timer = setInterval(() => { ticks++; if (f.leased) leasedTicks++ }, 1)
  try {
    const result = await f.repository.load_personal_knowledge({ kind: 'ai' })
    assert.deepEqual(result.entries, entries)
    assert.ok(ticks > 0, 'parsing and validation must leave the request thread responsive')
    assert.equal(leasedTicks, 0, 'worker waits must not retain a database connection')
  } finally { clearInterval(timer) }
})

test('prepared knowledge is an immutable snapshot and ordinary caller edits are revalidated', async () => {
  const original = { kind: 'ai', expectedRevision: '', entries: [entry('one')] }
  const prepared = await validateServerCommandPayload('save_personal_knowledge', original)
  original.entries[0].body = 'edited'
  assert.equal(prepared.entries[0].body, '知识正文')
  assert.equal(Object.isFrozen(original.entries), false)
  assert.throws(() => { prepared.entries[0].body = 'changed' }, TypeError)
  assert.throws(() => { prepared.entries[0].tags.push('changed') }, TypeError)
  original.entries[0].body = 'x'.repeat(80_001)
  await assert.rejects(validateServerCommandPayload('save_personal_knowledge', original), /body/)
})

test('invalid knowledge shapes are rejected before cloning or database access', async () => {
  const clone = globalThis.structuredClone
  globalThis.structuredClone = () => { throw new Error('unexpected clone') }
  try {
    for (const entries of [Array.from({ length: 2001 }, () => entry('one')), [{ ...entry('one'), body: ['large nested array'] }], [{ ...entry('one'), future: new Array(100_000).fill('nested') }]]) {
      await assert.rejects(validateServerCommandPayload('save_personal_knowledge', { kind: 'ai', expectedRevision: '', entries }), (error) => !/unexpected clone/.test(error.message))
    }
  } finally { globalThis.structuredClone = clone }
})

test('corrupt stored collections cannot be silently replaced', async () => {
  for (const serialized of ['{broken', JSON.stringify([{ ...entry('old'), futureField: true }])]) {
    const f = fixture([entry('old')])
    f.row.entries_json = serialized
    await assert.rejects(f.repository.save_personal_knowledge({ kind: 'ai', expectedRevision: f.row.revision, entries: [entry('new')] }))
    assert.equal(f.row.entries_json, serialized)
  }
})

test('an update during snapshot validation is rejected by the locked revision check', async () => {
  const f = fixture(Array.from({ length: 100 }, (_, index) => entry(index, '中'.repeat(80_000))))
  const revision = f.row.revision
  const pending = f.repository.save_personal_knowledge({ kind: 'ai', expectedRevision: revision, entries: [entry('new')] })
  const replacement = '22222222-2222-2222-2222-222222222222'
  const timer = setTimeout(() => { f.row.revision = replacement }, 1)
  try { await assert.rejects(pending, { code: 'PERSONAL_KNOWLEDGE_CONFLICT', statusCode: 409 }) }
  finally { clearTimeout(timer) }
  assert.equal(f.row.revision, replacement)
})

test('server validation preserves the shared JSON protocol for valid and invalid samples', async () => {
  const texts = ['plain', '中😀\n\t"\\', '\ud800', ' x ', 'x'.repeat(70_000)]
  let comparisons = 0
  for (let index = 0; index < 120; index++) {
    const payload = { kind: 'ai', expectedRevision: '', entries: [entry(index, texts[index % texts.length])] }
    if (index % 7 === 0) payload.entries[0].tags = ['duplicate', 'duplicate']
    if (index % 11 === 0) payload.entries[0].unknown = 'future'
    let expected
    try { expected = validateCommandPayload('save_personal_knowledge', payload) }
    catch (error) { await assert.rejects(validateServerCommandPayload('save_personal_knowledge', payload), { message: error.message }); comparisons++; continue }
    assert.deepEqual(await validateServerCommandPayload('save_personal_knowledge', payload), expected)
    comparisons++
  }
  assert.equal(comparisons, 120)
})

test('large examination string lists also enter the bounded Worker', async () => {
  const entries = Array.from({ length: 400 }, (_, index) => ({ id: `custom-${index}`, title: '方法', categoryId: 'retrieval', summary: '摘要', aliases: [], steps: Array.from({ length: 20 }, (_, step) => String(step).padStart(2, '0') + '中'.repeat(498)), boundary: '', rationale: '', sourceNote: '', keywords: [], formats: ['通用'], evidenceIds: [], classic: false, evidenceLevel: 'limited', origin: 'custom', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }))
  let calls = 0
  const original = Worker.prototype.postMessage
  Worker.prototype.postMessage = function (message, transfers) {
    if (message.payload?.operation === 'knowledge-encode') calls++
    return original.call(this, message, transfers)
  }
  try {
    const prepared = await validateServerCommandPayload('save_personal_knowledge', { kind: 'exam', expectedRevision: '', entries })
    assert.deepEqual(prepared.entries, entries)
    assert.equal(calls, 1)
  } finally { Worker.prototype.postMessage = original }
})

test('HTTP preparation is reused once and in-flight caller edits cannot change the saved snapshot', async () => {
  const f = fixture([entry('old')])
  const originalPayload = { kind: 'ai', expectedRevision: f.row.revision, entries: [entry('one', 'x'.repeat(70_000))] }
  const original = Worker.prototype.postMessage
  let encodes = 0
  Worker.prototype.postMessage = function (message, transfers) {
    if (message.payload?.operation === 'knowledge-encode') encodes++
    return original.call(this, message, transfers)
  }
  try {
    const pending = validateServerCommandPayload('save_personal_knowledge', originalPayload)
    originalPayload.entries[0].body = 'edited while preparing'
    const prepared = await pending
    const saved = await f.repository.save_personal_knowledge(prepared)
    assert.equal(saved.entries[0].body, 'x'.repeat(70_000))
    assert.equal(JSON.parse(f.row.entries_json)[0].body, saved.entries[0].body)
    assert.equal(encodes, 1, 'the authenticated HTTP payload must not be encoded again by the repository')
  } finally { Worker.prototype.postMessage = original }
})