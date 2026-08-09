import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createAccessRepository } from '../domain/access.repository.mjs'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import {
  insertMaterialSourceArtifact,
  loadMaterialSourceArtifactsForBackup,
  loadLatestMaterialSourceArtifact,
  losslessBackupMaterialValue,
  normalizeSourceArtifact,
  restoreMaterialSourceArtifactBackup,
  sourceArtifactCanonicalText,
  sourceArtifactPreferredCanonicalText,
} from './source-artifacts.mjs'

test('source artifacts preserve exact UTF-16 code units and verify original parts', () => {
  const original = '\uFEFF  alpha\r\n\tbeta\u00a0\u200b\n\nend  \u0000\ud800'
  const bytes = Buffer.from(original, 'utf16le')
  const artifact = normalizeSourceArtifact({
    schemaVersion: 1,
    sourceKind: 'clipboard',
    captureMode: 'paste-event',
    capturedAt: '2026-08-10T00:00:00.000Z',
    parts: [{
      mimeType: 'text/plain',
      role: 'original',
      encoding: 'utf-16le-code-units',
      dataBase64: bytes.toString('base64'),
      byteLength: bytes.byteLength,
      sha256: '',
    }],
  }, original)

  assert.equal(sourceArtifactCanonicalText(artifact), original)
  assert.equal(Buffer.from(artifact.parts[1].dataBase64, 'base64').toString('utf16le'), original)
  assert.equal(artifact.parts[1].byteLength, bytes.byteLength)
  assert.match(artifact.parts[1].sha256, /^[a-f0-9]{64}$/)
})

test('a verified canonical part remains authoritative across a lossy text-column fallback', () => {
  const exact = 'before\u0000\ud800after\r\n  '
  const canonical = normalizeSourceArtifact(null, exact).parts[0]
  const source = { parts: [canonical] }

  assert.equal(sourceArtifactPreferredCanonicalText(source, 'before�after\n'), exact)
  assert.equal(sourceArtifactCanonicalText(normalizeSourceArtifact(source, 'before�after\n')), exact)
})

test('source artifacts migrate and round-trip through SQLite', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['无损测试'])
    const exact = '  标题\r\n\t正文\n\n结尾  '
    const [item] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
      [Number(group.insertId), exact],
    )
    const itemId = Number(item.insertId)
    await insertMaterialSourceArtifact(connection, itemId, null, exact)
    const restored = await loadLatestMaterialSourceArtifact(connection, itemId)

    assert.equal(sourceArtifactCanonicalText(restored), exact)
    assert.equal(restored.integrityVerified, true)
    assert.equal(restored.revision, 1)
    const backupArtifacts = await loadMaterialSourceArtifactsForBackup(connection)
    assert.equal(sourceArtifactCanonicalText(backupArtifacts.get(itemId)?.[0]), exact)
    const [copy] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
      [Number(group.insertId), exact],
    )
    await restoreMaterialSourceArtifactBackup(connection, Number(copy.insertId), backupArtifacts.get(itemId), exact)
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, Number(copy.insertId))), exact)
    const [columns] = await connection.query('PRAGMA table_info(import_items)')
    assert.equal(columns.some((column) => column.name === 'source_artifact_json'), true)
  } finally {
    await connection.end()
  }
})

test('existing materials receive an immutable source baseline on upgrade', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS.slice(0, -1))
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['升级测试'])
    const exact = '\uFEFF  旧正文\r\n\t末尾  '
    const [item] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
      [Number(group.insertId), exact],
    )

    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)

    const artifact = await loadLatestMaterialSourceArtifact(connection, Number(item.insertId))
    assert.equal(sourceArtifactCanonicalText(artifact), exact)
    assert.equal(artifact.integrityVerified, true)
    assert.equal(artifact.revision, 1)
  } finally {
    await connection.end()
  }
})

test('ordinary add and batch replacement append exact source revisions', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['普通写入'])
    const groupId = Number(group.insertId)
    const snapshots = async (_conn, ids) => {
      const [rows] = await connection.query(
        `SELECT id, group_id, title, value, tags_json, revision
         FROM material_items WHERE id IN (${ids.map(() => '?').join(',')})`,
        ids,
      )
      return rows.map((row) => ({
        id: Number(row.id),
        groupId: Number(row.group_id),
        title: row.title,
        value: row.value,
        tags: JSON.parse(row.tags_json ?? '[]'),
        revision: Number(row.revision),
      }))
    }
    const repository = createMaterialsRepository({
      actorLabel: () => 'test',
      appData: async () => ({}),
      extractTags: () => [],
      loadMaterialSnapshots: snapshots,
      normalizeTags: (tags) => tags,
      parseLines: (value) => `${value}`.split(/\r?\n/).filter(Boolean),
      sha256: (value) => createHash('sha256').update(value).digest('hex'),
      sourceDeviceLabel: () => 'test',
      syncItemTags: async () => undefined,
      syncItemTagsBatch: async () => undefined,
      uniquePositiveIds: (values) => [...new Set(values.map(Number).filter((value) => value > 0))],
      withConfiguredConn: (handler) => handler(connection),
      writeDataVersion: async () => undefined,
      writeOperationJournal: async () => undefined,
    })

    await repository.add_items({ groupId, rawText: 'first', autoDeduplicate: false }, {})
    const [items] = await connection.execute('SELECT id FROM material_items WHERE group_id = ?', [groupId])
    const itemId = Number(items[0].id)
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, itemId)), 'first')

    await repository.batch_replace_items({ ids: [itemId], groupId, findText: 'first', replaceText: 'next' }, {})
    const latest = await loadLatestMaterialSourceArtifact(connection, itemId)
    assert.equal(sourceArtifactCanonicalText(latest), 'next')
    assert.equal(latest.revision, 2)
  } finally {
    await connection.end()
  }
})

test('bookmark capture preserves selection boundary whitespace and stores its source artifact', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['网页摘录'])
    const repository = createAccessRepository({
      actorLabel: () => 'test',
      appData: async () => ({}),
      jsonText: JSON.stringify,
      mergedTagsJson: (tags) => JSON.stringify(tags),
      sha256: (value) => createHash('sha256').update(value).digest('hex'),
      syncMaterialGroupTags: async () => undefined,
      withConfiguredConn: (handler) => handler(connection),
      writeOperationJournal: async () => undefined,
    })
    const exact = '  selected\r\ntext  '
    const saved = await repository.bookmark_save({
      groupId: Number(group.insertId),
      title: '摘录',
      selection: exact,
      url: 'https://example.com',
    }, {})

    const [items] = await connection.execute('SELECT value FROM material_items WHERE id = ?', [saved.itemId])
    assert.equal(items[0].value, exact)
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, saved.itemId)), exact)
  } finally {
    await connection.end()
  }
})

test('source artifact revisions are appended and never overwrite an earlier snapshot', async () => {
  const writes = []
  const conn = {
    execute: async (sql, params) => {
      if (sql.startsWith('SELECT COALESCE')) return [[{ next_revision: 3 }], []]
      writes.push({ sql, params })
      return [{ insertId: 9, affectedRows: 1 }, []]
    },
  }
  const result = await insertMaterialSourceArtifact(conn, 7, null, '  exact\r\ntext  ')

  assert.equal(result.revision, 3)
  assert.equal(sourceArtifactCanonicalText(result), '  exact\r\ntext  ')
  assert.equal(writes.length, 1)
  assert.match(writes[0].sql, /^INSERT INTO material_source_artifacts/m)
  assert.equal(writes[0].params[0], 7)
  assert.equal(writes[0].params[1], 3)
})

test('source artifact rejects a stored asset that differs from the captured file', () => {
  assert.throws(() => normalizeSourceArtifact({
    sourceKind: 'clipboard',
    captureMode: 'paste-event',
    files: [{
      sortOrder: 0,
      fileName: 'original.png',
      mimeType: 'image/png',
      byteLength: 4,
      lastModified: 0,
      sha256: 'a'.repeat(64),
    }],
  }, '', [{
    sortOrder: 0,
    fileName: 'stored.png',
    mimeType: 'image/png',
    fileSize: 4,
    contentHash: 'b'.repeat(64),
  }]), /完整性校验失败/)
})

test('backup material values preserve exact non-empty source text', () => {
  assert.equal(losslessBackupMaterialValue('  exact\r\ntext  ', []), '  exact\r\ntext  ')
  assert.equal(losslessBackupMaterialValue('  \t  ', []), '  \t  ')
  const exact = 'before\u0000\ud800after\r\n  '
  const artifact = normalizeSourceArtifact(null, exact)
  assert.equal(losslessBackupMaterialValue('before�after\n', [], [artifact]), exact)
  assert.equal(losslessBackupMaterialValue('', [{ fileName: 'one.png' }, { fileName: 'two.png' }]), 'one.png\ntwo.png')
})
