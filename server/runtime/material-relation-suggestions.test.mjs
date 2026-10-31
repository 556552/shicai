import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createRelationsRepository } from '../domain/relations.repository.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { loadRelationHealth, loadRelationSuggestions as loadSuggestionsWithLease } from './material-relation-suggestions.mjs'
import { rankRelationSuggestions, relationSuggestionConfig, suggestionTerms } from './material-relation-suggestions-ranking.mjs'
import { syncItemTagsBatch } from './tags.mjs'

const config = { candidateLimit: 40, textLimit: 6000, tagTextLimit: 8192 }
const suggestionPayload = (itemId, extra = {}) => validateCommandPayload('load_material_relation_suggestions', { itemId, ...extra })
const healthPayload = (extra = {}) => validateCommandPayload('load_material_relation_health', extra)
const loadRelationSuggestions = (conn, payload, options) => loadSuggestionsWithLease((handler) => handler(conn), payload, options)

function row(id, title, value = '', tags = [], itemType = 'text') {
  return { node_id: id, node_group_id: 1, node_group_name: 'Test', node_item_type: itemType, node_title: title, node_value: value, tags_json: JSON.stringify(tags) }
}

test('recommendations explain Chinese/English content and tag matches without inventing relation semantics', () => {
  const source = row(1, '光合作用 Photosynthesis', '叶绿体转化 solar energy。', ['植物'])
  const terms = suggestionTerms(source)
  const ranked = rankRelationSuggestions(source, [
    row(2, '声学', '声波频率'), row(3, 'Photosynthesis 实验', 'solar energy'), row(4, '植物标本', '', ['植物']),
  ], terms, 12)
  assert.deepEqual(new Set(ranked.map((item) => item.item.id)), new Set([3, 4]))
  assert.ok(ranked.find((item) => item.item.id === 3).reasons.some((reason) => /photosynthesis/.test(reason)))
  assert.ok(ranked.find((item) => item.item.id === 4).reasons.some((reason) => /共同标签：植物/.test(reason)))
  assert.ok(ranked.every((item) => item.score > 0 && item.item.valuePreview.length <= 240))
  assert.deepEqual(suggestionTerms(row(9, '', 'data:image/png;base64,notrealwords', [], 'image')), [])
  assert.deepEqual(suggestionTerms(row(10, '说明', '一个 这个 the and 123')), [])
  assert.deepEqual(rankRelationSuggestions(row(11, 'cat'), [row(12, 'education', 'concatenate')], ['cat'], 12), [])
})

test('suggestion budgets and health rules are validated before querying', () => {
  assert.equal(relationSuggestionConfig({}).candidateLimit, 240)
  assert.equal(relationSuggestionConfig({ RELATION_SUGGESTION_CANDIDATE_LIMIT: '999999' }).candidateLimit, 1000)
  assert.equal(relationSuggestionConfig({ RELATION_SUGGESTION_TEXT_LIMIT: 'invalid' }).textLimit, 6000)
  assert.throws(() => suggestionPayload(1, { limit: 100 }), /建议数量/)
  assert.throws(() => healthPayload({ kind: 'missing_prerequisite' }), /需要选择/)
  assert.throws(() => healthPayload({ afterId: -1 }), /分页游标/)
  assert.throws(() => healthPayload({ direction: 'sideways' }), /方向/)
  assert.throws(() => healthPayload({ typeKey: "x' OR 1" }), /关系类型标识/)
})

async function seed(conn) {
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [first] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['suggestion origin'])
  const [second] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['suggestion target'])
  const firstId = Number(first.insertId)
  const secondId = Number(second.insertId)
  const ids = {}
  for (const [name, title, value, tags, groupId] of [
    ['source', '光合作用 photosynthesis', '叶绿体转化 solar energy', ['植物'], firstId],
    ['tagged', '叶绿体研究', '植物生长实验', ['植物'], secondId],
    ['lexical', '光合作用 photosynthesis 实验', 'solar energy', [], secondId],
    ['unrelated', '声学 acoustics', '声波频率', [], firstId],
    ['disabled', '光合作用 photosynthesis 停用', 'solar energy', ['植物'], firstId],
    ['deleted', '光合作用 photosynthesis 删除', 'solar energy', ['植物'], firstId],
  ]) {
    const [result] = await conn.execute('INSERT INTO material_items (group_id, title, value, tags_json) VALUES (?, ?, ?, ?)', [groupId, title, value, JSON.stringify(tags)])
    ids[name] = Number(result.insertId)
  }
  await syncItemTagsBatch(conn, Object.values(ids).map((itemId) => ({ targetType: 'material', itemId, tags: itemId === ids.lexical || itemId === ids.unrelated ? [] : ['植物'] })))
  await conn.execute('UPDATE material_items SET enabled = 0 WHERE id = ?', [ids.disabled])
  await conn.execute('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [ids.deleted])
  await conn.execute("INSERT INTO material_relation_types (type_key, forward_name, reverse_name) VALUES ('prerequisite', '以前置资料为基础', '用于后续资料')")
  const repo = createRelationsRepository({ actorLabel: () => 'suggestions-test', withConfiguredConn: (handler) => handler(conn), withConfiguredReadConn: (handler) => handler(conn), writeOperationJournal: async () => {} })
  return { ids, firstId, secondId, repo }
}

async function verifyWorkflow(conn) {
  const { ids, firstId, secondId, repo } = await seed(conn)
  const [before] = await conn.query('SELECT COUNT(*) AS total FROM material_relations')
  const first = await repo.load_material_relation_suggestions(suggestionPayload(ids.source))
  assert.equal(first.sourceIsolated, true)
  assert.deepEqual(new Set(first.suggestions.map((entry) => entry.item.id)), new Set([ids.tagged, ids.lexical]))
  const [after] = await conn.query('SELECT COUNT(*) AS total FROM material_relations')
  assert.equal(Number(after[0].total), Number(before[0].total), 'reading suggestions never creates a relation')
  const scoped = await loadRelationSuggestions(conn, suggestionPayload(ids.source, { groupId: firstId }), config)
  assert.deepEqual(scoped.suggestions, [])
  await assert.rejects(() => loadRelationSuggestions(conn, suggestionPayload(ids.disabled), config), /不存在|停用/)
  await assert.rejects(() => loadRelationSuggestions(conn, suggestionPayload(ids.deleted), config), /不存在|停用/)

  await repo.save_material_relation({ sourceItemId: ids.source, targetItemId: ids.tagged, typeKey: 'prerequisite', context: '用户确认后的说明' })
  const accepted = await repo.load_material_relation_suggestions(suggestionPayload(ids.source))
  assert.equal(accepted.sourceIsolated, false)
  assert.deepEqual(accepted.suggestions.map((entry) => entry.item.id), [ids.lexical])
  await assert.rejects(() => repo.save_material_relation({ sourceItemId: ids.source, targetItemId: ids.tagged, typeKey: 'prerequisite', context: '不可覆盖' }), /已经存在/)
  const [stored] = await conn.query("SELECT context_text FROM material_relations WHERE type_key = 'prerequisite'")
  assert.equal(stored[0].context_text, '用户确认后的说明')

  const isolated = await repo.load_material_relation_health(healthPayload({ groupId: firstId }))
  assert.deepEqual(isolated.items.map((item) => item.id), [ids.unrelated], 'cross-library edges prevent false isolated warnings')
  const outgoing = await loadRelationHealth(conn, healthPayload({ kind: 'missing_prerequisite', typeKey: 'prerequisite', groupId: firstId }))
  assert.deepEqual(outgoing.items.map((item) => item.id), [ids.unrelated])
  const incoming = await loadRelationHealth(conn, healthPayload({ kind: 'missing_prerequisite', typeKey: 'prerequisite', direction: 'incoming' }))
  assert.ok(incoming.items.some((item) => item.id === ids.source))
  assert.ok(incoming.items.every((item) => item.id !== ids.tagged))
  const page = await loadRelationHealth(conn, healthPayload({ limit: 1 }))
  assert.equal(page.items.length, 1)
  assert.ok(page.nextCursor > 0)
  const next = await loadRelationHealth(conn, healthPayload({ afterId: page.nextCursor, limit: 1 }))
  assert.equal(next.items.length, 1)
  assert.ok(next.items[0].id > page.items[0].id)
  assert.equal(next.nextCursor, null)
  await assert.rejects(() => loadRelationHealth(conn, healthPayload({ kind: 'missing_prerequisite', typeKey: 'not_present' })), /非对称/)
  await conn.execute("UPDATE material_relation_types SET symmetric = 1 WHERE type_key = 'prerequisite'")
  await assert.rejects(() => loadRelationHealth(conn, healthPayload({ kind: 'missing_prerequisite', typeKey: 'prerequisite' })), /非对称/)
  await conn.execute("UPDATE material_relation_types SET symmetric = 0, enabled = 0 WHERE type_key = 'prerequisite'")
  await assert.rejects(() => loadRelationHealth(conn, healthPayload({ kind: 'missing_prerequisite', typeKey: 'prerequisite' })), /非对称/)
  await conn.execute("UPDATE material_relation_types SET enabled = 1 WHERE type_key = 'prerequisite'")

  await conn.execute('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [ids.tagged])
  const broken = await loadRelationHealth(conn, healthPayload({ groupId: firstId }))
  assert.ok(broken.items.some((item) => item.id === ids.source), 'deleted prerequisites are not valid edges')
  await conn.execute('UPDATE material_items SET deleted_at = NULL WHERE id = ?', [ids.tagged])
  await conn.execute('UPDATE material_groups SET archived = 1 WHERE id = ?', [secondId])
  assert.deepEqual((await loadRelationSuggestions(conn, suggestionPayload(ids.source), config)).suggestions, [])
  assert.equal((await loadRelationSuggestions(conn, suggestionPayload(ids.source), config)).sourceIsolated, true)
  await conn.execute('UPDATE material_groups SET archived = 0, deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [secondId])
  assert.deepEqual((await loadRelationSuggestions(conn, suggestionPayload(ids.source), config)).suggestions, [])
  await conn.execute('UPDATE material_groups SET deleted_at = NULL WHERE id = ?', [secondId])
  await conn.query('DELETE FROM material_relations')

  // 老资料仍通过标签 / 全文索引召回；补充候选只读取有界近期内容。
  await conn.query('INSERT INTO material_items (group_id, title, value) VALUES ?', [Array.from({ length: 45 }, (_, index) => [firstId, `noise ${index}`, 'unrelated content'])])
  const limited = await loadRelationSuggestions(conn, suggestionPayload(ids.source), config)
  assert.equal(limited.limited, true)
  assert.equal(limited.candidateCount, config.candidateLimit)
  assert.deepEqual(new Set(limited.suggestions.map((entry) => entry.item.id)), new Set([ids.tagged, ids.lexical]))
}

test('suggestions and health checks preserve explicit confirmation, scope, direction and cursor pagination', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try { await verifyWorkflow(conn) } finally { await conn.end() }
})

test('MySQL indexed suggestions and health checks execute against the production schema', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const database = `shicai_relation_suggestion_${process.pid}_${Date.now()}`
  const options = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT), user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database }
  const admin = await createMysqlConnection(options, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(options)
    await verifyWorkflow(conn)
  } finally {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.end()
  }
})