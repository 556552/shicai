import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createAccessRepository } from '../domain/access.repository.mjs'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createBackupData } from './backup-create.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { historyLikePattern } from './history-helpers.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

// 设置 MYSQL_TEST_PORT 时在专用临时 MySQL 库验证相同用例，绝不连接产品数据集。
async function openDatabase() {
  if (!process.env.MYSQL_TEST_PORT) {
    const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    return { conn, close: () => conn.end() }
  }
  const database = `shicai_fix_test_${process.pid}_${Date.now()}`
  const config = { driver: 'mysql', host: '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT), user: 'root', password: '', database }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    return { conn, close: async () => {
      await conn.end()
      await admin.query(`DROP DATABASE ${database}`)
      await admin.end()
    } }
  } catch (error) {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS ${database}`)
    await admin.end()
    throw error
  }
}

test('full backup preserves user configuration, archive metadata and remaps template group references', async () => {
  const { conn, close } = await openDatabase()
  try {
    const timestamp = '2024-02-03 04:05:06'
    const [category] = await conn.execute('INSERT INTO material_categories (name, created_at, updated_at) VALUES (?, ?, ?)', ['分类', timestamp, timestamp])
    const [group] = await conn.execute(
      'INSERT INTO material_groups (name, category_id, archived, archived_at, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)',
      ['归档库', category.insertId, timestamp, timestamp, timestamp],
    )
    await conn.execute('INSERT INTO material_items (group_id, value, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [group.insertId, '历史素材', '["保留"]', timestamp, timestamp])
    await conn.execute('INSERT INTO tags (name, color, group_name) VALUES (?, ?, ?)', ['保留', '#123456', '主题'])
    await conn.execute('INSERT INTO auto_tag_rules (name, pattern, target_tags_json, enabled, priority) VALUES (?, ?, ?, 0, 7)',
      ['规则', '历史', '["保留"]'])
    const groupId = Number(group.insertId)
    const config = { groupId, activeMixedGroupIds: [groupId], groupRatios: { [groupId]: 2 }, randomGroupQuotas: { [groupId]: 3 }, customOption: '保留扩展' }
    await conn.execute('INSERT INTO config_templates (template_type, name, config_json, source_group_id) VALUES (?, ?, ?, ?)',
      ['random', '模板', JSON.stringify(config), groupId])
    const backup = await createBackupData(conn, { assetMode: 'omit' })
    await conn.execute('INSERT INTO tags (name) VALUES (?)', ['目标库遗留'])
    await conn.execute('INSERT INTO auto_tag_rules (name) VALUES (?)', ['目标库遗留'])
    await conn.execute('INSERT INTO config_templates (template_type, name, config_json) VALUES (?, ?, ?)', ['display', '目标库遗留', '{}'])
    await restoreBackupData(conn, backup)
    const [[restoredGroup]] = await conn.query('SELECT * FROM material_groups WHERE name = ?', ['归档库'])
    const [[restoredItem]] = await conn.query('SELECT * FROM material_items WHERE value = ?', ['历史素材'])
    const [[restoredCategory]] = await conn.query('SELECT * FROM material_categories WHERE name = ?', ['分类'])
    assert.notEqual(Number(restoredGroup.id), groupId)
    assert.equal(Number(restoredGroup.archived), 1)
    assert.equal(restoredGroup.archived_at, timestamp)
    for (const row of [restoredGroup, restoredItem, restoredCategory]) {
      assert.equal(row.created_at, timestamp)
      assert.equal(row.updated_at, timestamp)
    }
    const [templates] = await conn.query('SELECT * FROM config_templates')
    assert.equal(templates.length, 1)
    const restoredId = Number(restoredGroup.id)
    assert.equal(Number(templates[0].source_group_id), restoredId)
    assert.deepEqual(JSON.parse(templates[0].config_json), { ...config, groupId: restoredId,
      activeMixedGroupIds: [restoredId], groupRatios: { [restoredId]: 2 }, randomGroupQuotas: { [restoredId]: 3 } })
    const [rules] = await conn.query('SELECT * FROM auto_tag_rules')
    assert.equal(rules.length, 1)
    assert.equal(rules[0].pattern, '历史')
    assert.equal(Number(rules[0].enabled), 0)
    assert.equal(Number(rules[0].priority), 7)
    const [tags] = await conn.query('SELECT name, color, group_name FROM tags ORDER BY name')
    assert.deepEqual(tags.map((row) => ({ ...row })), [{ name: '保留', color: '#123456', group_name: '主题' }])

    // 旧备份仍可恢复，缺失的新配置字段不得残留目标库设置。
    delete backup.configTemplates
    delete backup.autoTagRules
    delete backup.tags
    await restoreBackupData(conn, backup)
    const [legacyTemplates] = await conn.query('SELECT * FROM config_templates')
    assert.equal(legacyTemplates.length, 0)
    await assert.rejects(restoreBackupData(conn, { ...backup, autoTagRules: {} }), /autoTagRules/)
  } finally {
    await close()
  }
})

test('global import search finds later rows and text beyond the first-row preview without adding unrelated sessions', async () => {
  const { conn, close } = await openDatabase()
  try {
    const [session] = await conn.execute('INSERT INTO import_sessions (session_key, status) VALUES (?, ?)', ['regression-search', 'completed'])
    await conn.execute('INSERT INTO import_items (session_id, client_item_id, status, title, text_content, text_preview) VALUES (?, ?, ?, ?, ?, ?)',
      [session.insertId, 'first', 'completed', '普通条目', '普通正文', '普通预览'])
    await conn.execute('INSERT INTO import_items (session_id, client_item_id, status, title, text_content, text_preview) VALUES (?, ?, ?, ?, ?, ?)',
      [session.insertId, 'second', 'completed', '第二条目', '前缀'.repeat(300) + 'uniqueneedle', '前缀'])
    const repository = createAccessRepository({ historyLikePattern, withConfiguredConn: (fn) => fn(conn), withConfiguredReadConn: (fn) => fn(conn) })
    const result = await repository.global_search({ query: 'kind:import uniqueneedle', mode: 'lexical', limit: 8 })
    assert.equal(result.total, 1)
    assert.equal(result.groups.find((group) => group.kind === 'import')?.items[0]?.id, `import:${session.insertId}`)
    const missing = await repository.global_search({ query: 'kind:import neverpresentword', mode: 'lexical', limit: 8 })
    assert.equal(missing.total, 0)
  } finally {
    await close()
  }
})