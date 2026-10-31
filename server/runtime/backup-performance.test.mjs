import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { assertBackupSourceBudget } from './backup-budget.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { insertMaterialSourceArtifact, normalizeSourceArtifact, parseSourceArtifactJson, restoreMaterialSourceArtifactBackups, sourceArtifactCanonicalText } from './source-artifacts.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

// 设置 MYSQL_TEST_PORT 时在专用临时 MySQL 库验证相同用例，绝不连接产品数据集。
async function openDatabase() {
  if (!process.env.MYSQL_TEST_PORT) {
    const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    return { conn, close: () => conn.end() }
  }
  const database = `shicai_backup_test_${process.pid}_${Date.now()}`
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

test('backup source budget rejects oversized reading annotations before collecting rows', async () => {
  const { conn, close } = await openDatabase()
  try {
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['预算验证'])
    const [item] = await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, '正文'])
    await assertBackupSourceBudget(conn, 'omit')
    // 正常 API 允许每条笔记 10,000 字符；批注集合不能绕过 24 MiB 的装配预算。
    for (let offset = 0; offset < 3000; offset += 100) {
      await conn.query('INSERT INTO material_reading_annotations (item_id, annotation_type, start_offset, end_offset, note) VALUES ?', [
        Array.from({ length: 100 }, () => [item.insertId, 'note', 0, 1, 'x'.repeat(10_000)]),
      ])
    }
    for (const mode of ['omit', 'base64', 'path']) {
      await assert.rejects(assertBackupSourceBudget(conn, mode), /备份文本与结构数据超过/)
    }
  } finally { await close() }
})

test('backup budget covers every source table read by backup collection', async () => {
  let budgetSql = ''
  await assertBackupSourceBudget({ query: async (sql) => { budgetSql = sql; return [[{ estimated_bytes: 0 }]] } }, 'path')
  const loaders = ['backup-create-materials.mjs', 'backup-create-history.mjs', 'backup-create-learning-feedback.mjs',
    'backup-create-settings.mjs', 'backup-create-workflows.mjs', 'backup-timers.mjs', 'backup-action-counters.mjs', 'backup-local-automation.mjs',
    'backup-user-config.mjs', 'backup-personal-knowledge.mjs', 'material-relation-backup.mjs', 'competition-backup.mjs', 'competition-cohort-backup.mjs']
  const tables = new Set(['app_settings', 'generation_presets', 'material_source_artifacts'])
  for (const loader of loaders) {
    // 导出与恢复共用文件时，DELETE 的目标不是备份装配读取源；保留其子查询中的实际读取。
    const source = (await readFile(new URL(loader, import.meta.url), 'utf8')).replace(/\bDELETE\s+FROM\s+[a-z_]+/g, '')
    for (const match of source.matchAll(/(?:FROM|JOIN)\s+([a-z_]+)/g)) {
      if (!match[1].startsWith('graph_projection_')) tables.add(match[1])
    }
  }
  for (const column of ['installed_item_ids_json', 'setup_json', 'effective_config_json', 'definition_snapshot_json']) {
    assert.ok(budgetSql.includes(column), `工作流预算漏算 ${column}`)
  }
  for (const table of tables) assert.match(budgetSql, new RegExp(`\\b${table}\\b`), `备份预算漏算 ${table}`)
})

test('plain material restore batches artifacts and field remapping without per-item read queries', async () => {
  const { conn, close } = await openDatabase()
  try {
    const query = conn.query.bind(conn)
    let queries = 0
    conn.query = (sql, ...args) => { queries += 1; return query(sql, ...args) }
    await restoreBackupData(conn, { version: 11, groups: [{ name: '批量恢复', items: Array.from({ length: 500 }, (_, index) => ({
      backupId: `item-${index}`, value: `正文 ${index}`, tags: [],
    })) }] })
    conn.query = query
    assert.ok(queries < 650, `500 条纯文本恢复执行了 ${queries} 次 SQL`)
    const [[items]] = await conn.query('SELECT COUNT(*) AS total FROM material_items')
    const [[artifacts]] = await conn.query('SELECT COUNT(*) AS total, MIN(revision) AS min_revision, MAX(revision) AS max_revision FROM material_source_artifacts')
    assert.equal(Number(items.total), 500)
    assert.deepEqual(Object.fromEntries(Object.entries(artifacts).map(([key, value]) => [key, Number(value)])), { total: 500, min_revision: 1, max_revision: 1 })
  } finally { await close() }
})

// 性能差分参照：保留改造前逐条恢复逻辑，防止批次边界改变工件、修订号或附件校验语义。
async function restoreSourceArtifactBefore(conn, itemId, sourceArtifacts, canonicalText, options = {}) {
  const [assets] = await conn.execute(
    `SELECT file_name, mime_type, file_size, content_hash, sort_order
     FROM material_assets WHERE item_id = ? ORDER BY sort_order ASC, id ASC`,
    [itemId],
  )
  const artifacts = Array.isArray(sourceArtifacts) ? sourceArtifacts : []
  if (!artifacts.length) {
    await insertMaterialSourceArtifact(conn, itemId, null, canonicalText, assets)
    return
  }
  for (const sourceArtifact of artifacts) {
    let artifact = sourceArtifact
    if (sourceArtifact?.artifactPath) {
      if (typeof options.readArtifactJson !== 'function') throw new Error('备份缺少原始来源快照读取器')
      const artifactJson = await options.readArtifactJson(sourceArtifact)
      if (sourceArtifact.manifestSha256 && createHash('sha256').update(artifactJson).digest('hex') !== sourceArtifact.manifestSha256) {
        throw new Error(`素材 ${itemId} 的原始来源备份完整性校验失败`)
      }
      artifact = parseSourceArtifactJson(artifactJson)
      if (!artifact) throw new Error(`素材 ${itemId} 的原始来源备份无法解析`)
    }
    await insertMaterialSourceArtifact(conn, itemId, artifact, sourceArtifactCanonicalText(artifact), assets)
  }
}

test('batched source restore equals the previous implementation across revisions, assets and ZIP references', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-02T03:04:05Z') })
  const { conn, close } = await openDatabase()
  try {
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['差分验证'])
    const entries = []
    const references = new Map()
    for (let index = 0; index < 500; index += 1) {
      const canonicalText = `\uFEFF  正文 ${index}\r\n\t尾部  `
      const [result] = await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, canonicalText])
      const itemId = Number(result.insertId)
      if (index % 5 === 0) {
        // 只比较元数据，无需为工件恢复读取图片字节。
        await conn.execute(`INSERT INTO material_assets
          (item_id, file_name, file_path, mime_type, file_size, content_hash, sort_order)
          VALUES (?, ?, ?, 'image/png', 3, ?, 2)`, [itemId, `原图 ${index}.png`, `/test/${index}.png`, 'a'.repeat(64)])
      }
      const artifact = normalizeSourceArtifact({ capturedAt: '2025-01-02T03:04:05Z' }, canonicalText)
      const artifactJson = JSON.stringify(artifact)
      const reference = { artifactPath: `source-artifacts/${index}.json`, manifestSha256: createHash('sha256').update(artifactJson).digest('hex') }
      references.set(reference.artifactPath, artifactJson)
      const variants = [undefined, [], [artifact], [artifact, artifact], [reference], [null]]
      entries.push({ itemId, canonicalText, sourceArtifacts: variants[index % variants.length] })
      // 已有修订以及重复素材也必须保持顺序递增。
      if (index % 7 === 0) await insertMaterialSourceArtifact(conn, itemId, artifact, canonicalText)
    }
    const [seedRows] = await conn.query('SELECT item_id, revision, artifact_json FROM material_source_artifacts ORDER BY id')
    const options = { readArtifactJson: async (reference) => references.get(reference.artifactPath) }
    const repeated = [...entries, ...entries.slice(0, 3)]
    const select = 'SELECT item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256, byte_length, captured_at, artifact_json FROM material_source_artifacts ORDER BY item_id, revision'
    for (const entry of repeated) await restoreSourceArtifactBefore(conn, entry.itemId, entry.sourceArtifacts, entry.canonicalText, options)
    const [expected] = await conn.query(select)
    await conn.query('DELETE FROM material_source_artifacts')
    for (const row of seedRows) await insertMaterialSourceArtifact(conn, Number(row.item_id), JSON.parse(row.artifact_json), '')
    await restoreMaterialSourceArtifactBackups(conn, repeated, options)
    const [actual] = await conn.query(select)
    assert.deepEqual(actual.map((row) => ({ ...row })), expected.map((row) => ({ ...row })))
    const broken = { ...entries[0], sourceArtifacts: [{ artifactPath: 'bad.json', manifestSha256: 'b'.repeat(64) }] }
    await assert.rejects(restoreMaterialSourceArtifactBackups(conn, [broken], { readArtifactJson: async () => '{}' }), /完整性校验失败/)
  } finally { await close() }
})

test('batch field remapping preserves custom values, relation IDs and historical timestamps', async () => {
  const { conn, close } = await openDatabase()
  try {
    const timestamp = '2020-01-02 03:04:05'
    const fields = [{ id: 'link', name: '关联', type: 'relation', relationGroupBackupId: 'other' },
      { id: 'text', name: '说明', type: 'text' }]
    await restoreBackupData(conn, { version: 11, groups: [
      { backupId: 'group', name: '来源库', fieldSchema: { fields }, items: Array.from({ length: 205 }, (_, index) => ({
        backupId: `source-${index}`, value: `正文 ${index}`, createdAt: timestamp, updatedAt: timestamp,
        customFields: { link: ['target'], text: `字段 ${index}` },
      })) },
      { backupId: 'other', name: '关联库', items: [{ backupId: 'target', value: '关联目标' }] },
    ] })
    const [[target]] = await conn.query('SELECT id, group_id FROM material_items WHERE value = ?', ['关联目标'])
    const [[group]] = await conn.query('SELECT field_schema_json FROM material_groups WHERE name = ?', ['来源库'])
    assert.equal(JSON.parse(group.field_schema_json).fields[0].relationGroupId, Number(target.group_id))
    const [items] = await conn.query('SELECT custom_fields_json, created_at, updated_at FROM material_items WHERE value <> ? ORDER BY id', ['关联目标'])
    assert.equal(items.length, 205)
    for (const [index, item] of items.entries()) {
      assert.deepEqual(JSON.parse(item.custom_fields_json), { link: [Number(target.id)], text: `字段 ${index}` })
      assert.equal(item.created_at, timestamp)
      assert.equal(item.updated_at, timestamp)
    }
  } finally { await close() }
})

test('restore batches reading annotations and learning attempts while preserving values and references', async () => {
  const { conn, close } = await openDatabase()
  try {
    const query = conn.query.bind(conn)
    const writes = { annotations: 0, attempts: 0 }
    conn.query = (sql, ...args) => {
      if (/INSERT INTO material_reading_annotations/i.test(sql)) writes.annotations += 1
      if (/INSERT INTO learning_attempts/i.test(sql)) writes.attempts += 1
      return query(sql, ...args)
    }
    const annotations = Array.from({ length: 403 }, (_, index) => ({
      annotationType: index === 1 ? 'bookmark' : 'note', startOffset: 1, endOffset: 4,
      note: `笔记 ${index}`, createdAt: '2025-01-02 03:04:05', updatedAt: '2025-01-02 03:04:05',
    }))
    const attempts = Array.from({ length: 403 }, (_, index) => ({
      sessionBackupId: 'session-1', objectType: 'material', objectBackupId: 'item-1',
      stepKey: `step-${index}`, response: `回答 ${index}`, createdAt: '2025-01-02 03:04:05',
    }))
    attempts.push({ sessionBackupId: 'missing', stepKey: 'ignored' })
    await restoreBackupData(conn, {
      version: 11,
      groups: [{ name: '恢复验证', items: [{ backupId: 'item-1', value: '测试正文', reading: { annotations } }] }],
      learningSessions: [{ backupId: 'session-1', sourceType: 'material', sourceBackupId: 'item-1' }],
      learningAttempts: attempts,
    })
    conn.query = query
    assert.deepEqual(writes, { annotations: 3, attempts: 3 })
    const [savedAnnotations] = await conn.query('SELECT annotation_type, start_offset, end_offset, excerpt, note, created_at FROM material_reading_annotations ORDER BY id')
    assert.equal(savedAnnotations.length, 403)
    assert.equal(savedAnnotations[0].excerpt, '试正文')
    assert.equal(savedAnnotations[1].end_offset, 1)
    assert.equal(savedAnnotations[1].excerpt, null)
    assert.equal(savedAnnotations[402].note, '笔记 402')
    const [savedAttempts] = await conn.query('SELECT a.step_key, a.response_text, a.object_id, s.source_id FROM learning_attempts a JOIN learning_sessions s ON s.id = a.session_id ORDER BY a.id')
    assert.equal(savedAttempts.length, 403)
    assert.equal(savedAttempts[402].response_text, '回答 402')
    assert.equal(Number(savedAttempts[0].object_id), Number(savedAttempts[0].source_id))
  } finally { await close() }
})