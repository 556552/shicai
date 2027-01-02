import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadGroups } from './app-data.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('group metadata counts UTF-8 body and unique live files without multiplying item counts', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const group = async (name) => Number((await conn.execute(
    'INSERT INTO material_groups (name, created_at, updated_at) VALUES (?, ?, ?)',
    [name, '2024-01-01 00:00:00', '2024-01-02 00:00:00'],
  ))[0].insertId)
  const mainId = await group('正文与文件')
  const otherId = await group('另一素材库')
  const emptyId = await group('空库')
  const item = async (groupId, value, enabled = 1, deleted = false) => Number((await conn.execute(
    'INSERT INTO material_items (group_id, value, enabled, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?)',
    [groupId, value, enabled, '2025-03-01 00:00:00', deleted ? '2025-04-01 00:00:00' : null],
  ))[0].insertId)
  const first = await item(mainId, '你好a')
  const second = await item(mainId, '🙂', 0)
  const removed = await item(mainId, '不应计入', 1, true)
  const other = await item(otherId, 'x')
  await conn.query(`INSERT INTO material_assets (item_id, file_name, file_path, mime_type, file_size, created_at) VALUES ?`, [[
    [first, 'shared.bin', 'shared.bin', 'application/octet-stream', 10, '2025-04-01 00:00:00'],
    [second, 'shared.bin', 'shared.bin', 'application/octet-stream', 10, '2025-04-01 00:00:00'],
    [first, 'attachment.bin', 'attachment.bin', 'application/octet-stream', 20, '2025-04-01 00:00:00'],
    [first, 'Shared.bin', 'Shared.bin', 'application/octet-stream', 40, '2025-04-01 00:00:00'],
    [removed, 'removed.bin', 'removed.bin', 'application/octet-stream', 999, '2029-01-01 00:00:00'],
    [other, 'shared.bin', 'shared.bin', 'application/octet-stream', 10, '2025-04-01 00:00:00'],
  ]])
  const file = async (name, size, deleted = false) => Number((await conn.execute(
    `INSERT INTO library_files (group_id, file_name, relative_path, mime_type, content_hash, file_path, file_size, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [mainId, name, name, 'application/octet-stream', 'a'.repeat(64), name, size,
      deleted ? '2029-01-01 00:00:00' : '2025-05-01 00:00:00', deleted ? '2029-01-02 00:00:00' : null],
  ))[0].insertId)
  await file('shared.bin', 10)
  const original = await file('original.bin', 100)
  const deletedFile = await file('deleted.bin', 999, true)
  await conn.query(`INSERT INTO library_file_resources
    (file_id, relative_path, path_hash, file_name, mime_type, file_size, content_hash, file_path, created_at) VALUES ?`, [[
    [original, 'attachment.bin', 'b'.repeat(64), 'attachment.bin', 'application/octet-stream', 20, 'a'.repeat(64), 'attachment.bin', '2025-06-01 00:00:00'],
    [original, 'resource.bin', 'c'.repeat(64), 'resource.bin', 'application/octet-stream', 30, 'a'.repeat(64), 'resource.bin', '2025-07-01 00:00:00'],
    [deletedFile, 'removed-resource.bin', 'd'.repeat(64), 'removed-resource.bin', 'application/octet-stream', 999, 'a'.repeat(64), 'removed-resource.bin', '2029-01-03 00:00:00'],
  ]])
  let queryCount = 0
  const groups = await loadGroups({ query: (...args) => { queryCount += 1; return conn.query(...args) } }, { includeDisplayFeedback: false })
  assert.equal(queryCount, 1, 'metadata is aggregated in one query for all groups')
  const main = groups.find((entry) => entry.id === mainId)
  assert.equal(main.itemCount, 2)
  assert.equal(main.enabledCount, 1)
  assert.equal(main.sizeBytes, Buffer.byteLength('你好a🙂') + 10 + 20 + 40 + 100 + 30)
  assert.equal(main.updatedAt, '2024-01-02 00:00:00')
  assert.equal(main.lastUpdatedAt, '2025-07-01 00:00:00')
  assert.equal(groups.find((entry) => entry.id === otherId).sizeBytes, 11, 'shared paths count once in each owning group')
  const empty = groups.find((entry) => entry.id === emptyId)
  assert.equal(empty.sizeBytes, 0)
  assert.equal(empty.lastUpdatedAt, empty.updatedAt)
})

test('MySQL item totals match the original aggregation after upgrades, edits, moves and recovery', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const config = {
    driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_TEST_PORT), user: process.env.MYSQL_TEST_USER || 'root',
    password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_group_totals_${process.pid}_${Date.now()}`,
  }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS.filter(({ version }) => version <= 91))
    const [left] = await conn.execute("INSERT INTO material_groups (name) VALUES ('左')")
    const [right] = await conn.execute("INSERT INTO material_groups (name) VALUES ('右')")
    const values = Array.from({ length: 2023 }, (_, i) => [
      i % 2 ? left.insertId : right.insertId, `第${i}条🙂`, i % 3 ? 1 : 0, i % 7 ? null : '2024-01-01 00:00:00',
    ])
    await conn.query('INSERT INTO material_items (group_id, value, enabled, deleted_at) VALUES ?', [values])
    const migration = SCHEMA_MIGRATIONS.find(({ version }) => version === 92)
    assert.ok(migration)
    // DDL 会独立提交。模拟第二批中断，确认第一批也回滚，随后通过正常迁移入口重试。
    let batches = 0
    const interrupted = {
      driver: conn.driver,
      beginTransaction: conn.beginTransaction.bind(conn),
      commit: conn.commit.bind(conn),
      rollback: conn.rollback.bind(conn),
      query(sql, params) {
        if (sql.startsWith('INSERT INTO material_catalog_totals') && ++batches === 2) throw new Error('模拟回填中断')
        return conn.query(sql, params)
      },
    }
    await assert.rejects(migration.up(interrupted), /模拟回填中断/)
    const [[{ count }]] = await conn.query('SELECT COUNT(*) AS count FROM material_catalog_totals')
    assert.equal(Number(count), 0)
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS.filter(({ version }) => version <= 92))
    // 使用同一 MySQL 数据集的旧全量 SQL 逐项比对，覆盖同秒等长更新和跨库移动。
    const compare = async () => {
      const options = { includeDisplayFeedback: false }
      const expected = await loadGroups({ query: conn.query.bind(conn) }, options)
      assert.deepEqual(await loadGroups(conn, options), expected)
    }
    await compare()
    await migration.up(conn)
    await compare()
    // 旧触发器写入同库第二条时可能漏索引。升级后既要找回旧正文，也要能搜到新增和修改。
    const indexed = async (id, term) => {
      const [items] = await conn.query(`SELECT id FROM material_items WHERE id = ?
        AND MATCH(title, value, tags_json, note) AGAINST (? IN BOOLEAN MODE)`, [id, term])
      const [pages] = await conn.query(`SELECT material_id FROM material_page_search_projection
        WHERE material_id = ? AND MATCH(search_text) AGAINST (? IN BOOLEAN MODE)`, [id, term])
      assert.equal(items.length, 1, term)
      assert.equal(pages.length, 1, term)
    }
    const [legacy] = await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '旧版光合作用')", [left.insertId])
    // 92 的备份可能只有搜索迁移登记，93 必须在建索引之前补表。
    await conn.query('DROP TABLE material_page_search_projection')
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    await indexed(legacy.insertId, '光合')
    const [added] = await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '新增生物学')", [left.insertId])
    await indexed(added.insertId, '生物')
    await conn.execute("UPDATE material_items SET value = '修改后天文学' WHERE id = ?", [added.insertId])
    await indexed(added.insertId, '天文')
    await conn.query("UPDATE material_items SET enabled = 1 - enabled, value = CONCAT(value, 'a') WHERE MOD(id, 3) = 0")
    await compare()
    await conn.execute('UPDATE material_items SET group_id = ? WHERE MOD(id, 5) = 0', [right.insertId])
    await compare()
    await conn.query('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP WHERE MOD(id, 11) = 0')
    await compare()
    await conn.beginTransaction()
    await conn.query('UPDATE material_items SET deleted_at = NULL')
    await compare()
    await conn.rollback()
    await compare()
    await conn.query('DELETE FROM material_items')
    await compare()
    // 用实际恢复流程检查清库、外键级联、重新分配的库 ID 和提交前失败回滚。
    const { createBackupData } = await import('./backup-create.mjs')
    const { restoreBackupData } = await import('./backup-restore.mjs')
    await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '恢复🙂')", [left.insertId])
    const backup = await createBackupData(conn, { assetMode: 'omit' })
    await conn.query("UPDATE material_items SET value = '待保留数据', enabled = 0")
    await assert.rejects(restoreBackupData(conn, backup, {
      afterRestore: () => { throw new Error('模拟回滚') },
    }), /模拟回滚/)
    await compare()
    await restoreBackupData(conn, backup)
    await compare()
    // 版本已登记但备份不完整时，也必须重建触发器和汇总基线。
    await conn.query('DROP TRIGGER material_catalog_insert')
    await conn.query("INSERT INTO material_items(group_id, value) SELECT id, '补录' FROM material_groups LIMIT 1")
    await assert.rejects(runSchemaMigrations(conn, SCHEMA_MIGRATIONS), /db-init/)
    const [[remaining]] = await conn.query("SELECT COUNT(*) AS n FROM information_schema.triggers WHERE trigger_schema = DATABASE() AND trigger_name IN ('material_catalog_delete','material_catalog_update')")
    assert.equal(Number(remaining.n), 2)
    await conn.query('DROP TRIGGER material_page_search_item_update')
    await conn.query("UPDATE material_items SET value = '回填新内容' WHERE value = '补录'")
    await conn.query('DROP TRIGGER material_page_search_item_insert')
    const [missing] = await conn.query("INSERT INTO material_items(group_id, value) SELECT id, '恢复天文' FROM material_groups LIMIT 1")
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS, { verifyCatalog: true })
    await compare()
    const [[changed]] = await conn.query("SELECT id FROM material_items WHERE value = '回填新内容'")
    await indexed(changed.id, '回填')
    await indexed(missing.insertId, '天文')
    await conn.query('UPDATE material_catalog_totals SET item_count = item_count + 1')
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS, { verifyCatalog: true })
    await compare()
    // 同名错列索引和丢失的统计触发器都必须在恢复时修复，已有命中记录保持不变。
    await conn.query('ALTER TABLE material_items DROP INDEX ftx_material_global_search_ngram, ADD FULLTEXT KEY ftx_material_global_search_ngram (title)')
    await assert.rejects(runSchemaMigrations(conn, SCHEMA_MIGRATIONS), /db-init/)
    await conn.query('DROP TRIGGER random_stats_item_insert')
    await conn.query('UPDATE random_item_stats SET hit_count = 9 WHERE item_id = ?', [changed.id])
    const [missed] = await conn.query("INSERT INTO material_items(group_id,value) SELECT id, '缺失统计' FROM material_groups LIMIT 1")
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS, { verifyCatalog: true })
    await indexed(missed.insertId, '缺失')
    const [fresh] = await conn.query("INSERT INTO material_items(group_id,value) SELECT id, '后续新增' FROM material_groups LIMIT 1")
    const [stats] = await conn.query('SELECT hit_count FROM random_item_stats WHERE item_id IN (?, ?, ?) ORDER BY item_id',
      [changed.id, missed.insertId, fresh.insertId])
    assert.deepEqual(stats.map((row) => Number(row.hit_count)), [9, 0, 0])
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  } finally {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
    await admin.end()
  }
})