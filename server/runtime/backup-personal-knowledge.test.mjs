import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createBackupData } from './backup-create.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { createBackupZip, inspectBackupZip, restoreBackupZip } from './backup-zip.mjs'
import { assertBackupSourceBudget } from './backup-budget.mjs'
import { loadPersonalKnowledge, writePersonalKnowledge } from './personal-knowledge.mjs'
import { createPersonalKnowledgeRepository } from '../domain/personalknowledge.repository.mjs'

const ai = {
  id: 'custom:backup-ai', title: '个人知识', category: '工程', summary: '摘要', body: '保留完整正文与来源',
  sourceLabel: '笔记', sourceUrl: 'https://example.com/article', tags: ['实践'],
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T01:00:00.000Z',
}
const exam = {
  id: 'custom-backup-exam', title: '学习方法', categoryId: 'retrieval', summary: '摘要', aliases: [], steps: ['主动回忆'],
  boundary: '应用边界', rationale: '个人经验', sourceNote: '来源', keywords: ['回忆'], formats: ['通用'],
  evidenceIds: [], classic: false, evidenceLevel: 'limited', origin: 'custom',
  createdAt: ai.createdAt, updatedAt: ai.updatedAt,
}

async function fixture(t) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  return conn
}

test('JSON and ZIP backups restore both knowledge collections and rotate live revisions', async (t) => {
  const conn = await fixture(t)
  const first = await writePersonalKnowledge(conn, 'ai', [ai])
  await writePersonalKnowledge(conn, 'exam', [exam])
  const backup = await createBackupData(conn, { assetMode: 'base64' })
  assert.deepEqual(backup.personalKnowledge, [{ kind: 'ai', entries: [ai] }, { kind: 'exam', entries: [exam] }])
  assert.equal(JSON.stringify(backup.personalKnowledge).includes(first.revision), false)
  const zip = await createBackupZip(conn, { includeMedia: false, createBackupData })
  assert.deepEqual((await inspectBackupZip(zip.buffer)).backup.personalKnowledge, backup.personalKnowledge)
  for (const restore of [
    () => restoreBackupData(conn, JSON.parse(JSON.stringify(backup))),
    () => restoreBackupZip(conn, zip.buffer, { restoreBackupData }),
  ]) {
    const old = await writePersonalKnowledge(conn, 'ai', [{ ...ai, body: '备份后的修改' }])
    await restore()
    const actual = await loadPersonalKnowledge(conn, 'ai')
    assert.deepEqual(actual.entries, [ai])
    assert.notEqual(actual.revision, old.revision)
    assert.notEqual(actual.revision, first.revision)
    assert.deepEqual((await loadPersonalKnowledge(conn, 'exam')).entries, [exam])
    const repo = createPersonalKnowledgeRepository({ withConfiguredConn: (handler) => handler(conn) })
    await assert.rejects(repo.save_personal_knowledge({ kind: 'ai', expectedRevision: old.revision, entries: [] }), { code: 'PERSONAL_KNOWLEDGE_CONFLICT' })
  }
})

test('legacy backups preserve knowledge while explicit empty snapshots clear it without revision ABA', async (t) => {
  const conn = await fixture(t)
  const before = await writePersonalKnowledge(conn, 'ai', [ai])
  await restoreBackupData(conn, { version: 12, groups: [] })
  const preserved = await loadPersonalKnowledge(conn, 'ai')
  assert.deepEqual(preserved.entries, [ai])
  assert.notEqual(preserved.revision, before.revision)
  assert.notEqual((await loadPersonalKnowledge(conn, 'exam')).revision, '')
  await restoreBackupData(conn, { version: 12, groups: [], personalKnowledge: [] })
  for (const kind of ['ai', 'exam']) {
    const cleared = await loadPersonalKnowledge(conn, kind)
    assert.deepEqual(cleared.entries, [])
    assert.notEqual(cleared.revision, '')
  }
  const repo = createPersonalKnowledgeRepository({ withConfiguredConn: (handler) => handler(conn) })
  await assert.rejects(repo.save_personal_knowledge({ kind: 'exam', expectedRevision: '', entries: [exam] }), { code: 'PERSONAL_KNOWLEDGE_CONFLICT' })
})

test('malformed knowledge is rejected before destructive restore and late failures roll back contents and revisions', async (t) => {
  const conn = await fixture(t)
  const original = await writePersonalKnowledge(conn, 'ai', [ai])
  await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['应保留的素材库'])
  for (const personalKnowledge of [
    null, {}, [{ kind: 'other', entries: [] }], [{ kind: 'ai', entries: [ai, ai] }],
    [{ kind: 'ai', entries: [] }, { kind: 'ai', entries: [] }],
    [{ kind: 'ai', entries: [{ ...ai, body: 'x'.repeat(80_001) }] }],
  ]) {
    await assert.rejects(restoreBackupData(conn, { groups: [], personalKnowledge }))
    assert.deepEqual(await loadPersonalKnowledge(conn, 'ai'), original)
    const [[group]] = await conn.query('SELECT COUNT(*) AS total FROM material_groups WHERE name = ?', ['应保留的素材库'])
    assert.equal(Number(group.total), 1)
  }
  await assert.rejects(restoreBackupData(conn, { groups: [], personalKnowledge: [] }, {
    afterRestore: () => { throw new Error('模拟恢复事务失败') },
  }), /模拟恢复事务失败/)
  assert.deepEqual(await loadPersonalKnowledge(conn, 'ai'), original)
})

test('ZIP verification validates knowledge and source budget includes its serialized bytes', async (t) => {
  const malformed = await createBackupZip({}, { includeMedia: false, createBackupData: async () => ({
    version: 12, groups: [], personalKnowledge: [{ kind: 'ai', entries: [ai, ai] }],
  }) })
  await assert.rejects(inspectBackupZip(malformed.buffer), /编号无效或重复/)
  const conn = await fixture(t)
  await writePersonalKnowledge(conn, 'ai', [ai])
  // 绕过业务校验模拟超大旧数据；预算必须在正文读取和 JSON 装配前阻止它。
  await conn.execute('UPDATE personal_knowledge_collections SET entries_json = ? WHERE kind = ?', ['x'.repeat(25 * 1024 * 1024), 'ai'])
  for (const mode of ['omit', 'base64', 'path']) await assert.rejects(assertBackupSourceBudget(conn, mode), /备份文本与结构数据超过/)
})