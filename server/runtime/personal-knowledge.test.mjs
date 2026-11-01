import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createPersonalKnowledgeRepository } from '../domain/personalknowledge.repository.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { validateSchemaMigrationImplementations } from '../db/migrations.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createPersonalKnowledgeSchema } from './personal-knowledge-schema.mjs'
import { loadPersonalKnowledge, writePersonalKnowledge } from './personal-knowledge.mjs'
import { PERSONAL_KNOWLEDGE_EXAM_CATEGORY_IDS } from '../../shared/personalKnowledge.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { commandAllowedInReadOnly } from './access.mjs'
import { changeResourcesForCommand } from './change-events.mjs'

const entry = (id = 'custom:one', body = '知识正文') => ({
  id, body, title: '知识标题', category: '实践', summary: '摘要', sourceLabel: '', sourceUrl: '', tags: ['测试'],
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
})
const examEntry = {
  id: 'custom-example', title: '方法', categoryId: 'retrieval', summary: '摘要', aliases: [], steps: ['主动回忆'],
  boundary: '边界', rationale: '依据', sourceNote: '', keywords: [], formats: ['通用'], evidenceIds: [],
  classic: false, evidenceLevel: 'limited', origin: 'custom',
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
}

async function fixture(t) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await createPersonalKnowledgeSchema(conn)
  return createPersonalKnowledgeRepository({ withConfiguredConn: (handler) => handler(conn) })
}

test('personal knowledge saves both collections without sharing their revisions', async (t) => {
  const repository = await fixture(t)
  assert.deepEqual(await repository.load_personal_knowledge({ kind: 'ai' }), { kind: 'ai', revision: '', entries: [], updatedAt: null })
  const ai = await repository.save_personal_knowledge({ kind: 'ai', expectedRevision: '', entries: [entry()] })
  const exam = await repository.save_personal_knowledge({ kind: 'exam', expectedRevision: '', entries: [examEntry] })
  assert.match(ai.revision, /^[a-f0-9-]{36}$/)
  assert.notEqual(exam.revision, ai.revision)
  assert.deepEqual((await repository.load_personal_knowledge({ kind: 'ai' })).entries, [entry()])
  assert.deepEqual((await repository.load_personal_knowledge({ kind: 'exam' })).entries, [examEntry])
})

test('stale edits and stale first saves cannot overwrite another device', async (t) => {
  const repository = await fixture(t)
  const first = await repository.save_personal_knowledge({ kind: 'ai', expectedRevision: '', entries: [entry()] })
  await assert.rejects(repository.save_personal_knowledge({ kind: 'ai', expectedRevision: '', entries: [] }), { code: 'PERSONAL_KNOWLEDGE_CONFLICT', statusCode: 409 })
  const second = await repository.save_personal_knowledge({ kind: 'ai', expectedRevision: first.revision, entries: [entry('custom:one', '其他设备更新')] })
  assert.notEqual(second.revision, first.revision)
  await assert.rejects(repository.save_personal_knowledge({ kind: 'ai', expectedRevision: first.revision, entries: [] }), { code: 'PERSONAL_KNOWLEDGE_CONFLICT' })
  assert.equal((await repository.load_personal_knowledge({ kind: 'ai' })).entries[0].body, '其他设备更新')
  const cleared = await repository.save_personal_knowledge({ kind: 'ai', expectedRevision: second.revision, entries: [] })
  assert.notEqual(cleared.revision, '')
  assert.deepEqual(cleared.entries, [])
})

test('invalid collections reject all entries without discarding the saved data', async (t) => {
  const repository = await fixture(t)
  const saved = await repository.save_personal_knowledge({ kind: 'ai', expectedRevision: '', entries: [entry()] })
  for (const entries of [
    [entry(), entry()],
    [entry(), { ...entry('custom:two'), body: 'x'.repeat(80_001) }],
    [{ ...entry(), unknown: 'future data' }],
    [{ ...entry(), sourceUrl: 'javascript:alert(1)' }],
    [{ ...entry(), tags: ['重复', '重复'] }],
    [{ ...entry(), updatedAt: 'not a date' }],
  ]) await assert.rejects(repository.save_personal_knowledge({ kind: 'ai', expectedRevision: saved.revision, entries }))
  assert.deepEqual(await repository.load_personal_knowledge({ kind: 'ai' }), saved)
})

test('knowledge command validation enforces kind, explicit revision and collection limits', () => {
  assert.throws(() => validateCommandPayload('load_personal_knowledge', { kind: 'other' }))
  assert.throws(() => validateCommandPayload('save_personal_knowledge', { kind: 'ai', entries: [] }))
  assert.throws(() => validateCommandPayload('save_personal_knowledge', { kind: 'exam', expectedRevision: '', entries: Array.from({ length: 501 }, (_, index) => ({ ...examEntry, id: `custom-${index}` })) }))
  assert.throws(() => validateCommandPayload('save_personal_knowledge', { kind: 'exam', expectedRevision: '', entries: [{ ...examEntry, evidenceLevel: 'strong' }] }))
  assert.throws(() => validateCommandPayload('save_personal_knowledge', { kind: 'exam', expectedRevision: '', entries: [{ ...examEntry, categoryId: 'unsupported' }] }))
  assert.deepEqual(validateCommandPayload('load_personal_knowledge', { kind: 'ai' }), { kind: 'ai' })
})

test('knowledge collections remain within the shared UTF-8 byte budget', () => {
  const entries = Array.from({ length: 110 }, (_, index) => entry(`custom:${index}`, '中'.repeat(80_000)))
  assert.throws(() => validateCommandPayload('save_personal_knowledge', { kind: 'ai', expectedRevision: '', entries }), /24 MiB/)
})

test('knowledge read-only access, invalidations and migration contract are registered', () => {
  assert.equal(commandAllowedInReadOnly('load_personal_knowledge'), true)
  assert.equal(commandAllowedInReadOnly('save_personal_knowledge'), false)
  assert.deepEqual(changeResourcesForCommand('load_personal_knowledge'), [])
  assert.ok(changeResourcesForCommand('save_personal_knowledge').some((resource) => resource.name === 'personal-knowledge'))
  assert.ok(changeResourcesForCommand('restore_backup').some((resource) => resource.name === 'personal-knowledge'))
  validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)
})

test('writes use a locking current read while ordinary collection reads stay nonlocking', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await createPersonalKnowledgeSchema(conn)
  const reads = []
  const execute = conn.execute.bind(conn)
  conn.execute = (sql, params) => {
    if (/^SELECT .* FROM personal_knowledge_collections/.test(sql)) reads.push(sql)
    return execute(sql, params)
  }
  const repository = createPersonalKnowledgeRepository({ withConfiguredConn: (handler) => handler(conn) })
  const first = await repository.save_personal_knowledge({ kind: 'ai', expectedRevision: '', entries: [entry()] })
  // SQLite 兼容层去掉锁语法；这里验证发送给 MySQL 的锁契约，不冒充真实 MySQL 并发压测。
  assert.ok(reads.some((sql) => /FOR UPDATE$/.test(sql)))
  reads.length = 0
  const beforeRestore = await repository.save_personal_knowledge({ kind: 'ai', expectedRevision: first.revision, entries: [entry()] })
  assert.ok(reads.some((sql) => /FOR UPDATE$/.test(sql)))
  reads.length = 0
  await repository.load_personal_knowledge({ kind: 'ai' })
  assert.doesNotMatch(reads[0], /FOR UPDATE/)
  const restored = await writePersonalKnowledge(conn, 'ai', [entry('custom:restored', '恢复内容')])
  assert.notEqual(restored.revision, beforeRestore.revision)
  await assert.rejects(repository.save_personal_knowledge({ kind: 'ai', expectedRevision: beforeRestore.revision, entries: [] }), { code: 'PERSONAL_KNOWLEDGE_CONFLICT' })
  assert.deepEqual(await loadPersonalKnowledge(conn, 'ai'), restored)
})

test('server examination category protocol matches every frontend category', () => {
  const source = readFileSync(new URL('../../src/modules/examKnowledge.ts', import.meta.url), 'utf8')
  const catalog = source.split('export const EXAM_CATEGORIES:')[1]?.split('\n]')[0] ?? ''
  const categoryIds = [...catalog.matchAll(/\{ id: '([^']+)'/g)].map((match) => match[1])
  assert.ok(categoryIds.length > 0)
  assert.deepEqual([...PERSONAL_KNOWLEDGE_EXAM_CATEGORY_IDS].sort(), categoryIds.sort())
  for (const categoryId of categoryIds) {
    const entries = [{ ...examEntry, categoryId }]
    assert.deepEqual(validateCommandPayload('save_personal_knowledge', { kind: 'exam', expectedRevision: '', entries }).entries, entries)
  }
})