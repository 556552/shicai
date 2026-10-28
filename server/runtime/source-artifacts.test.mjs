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
  loadMaterialSourceArtifactBackup,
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
  assert.deepEqual(artifact.parts.map((part) => part.role), ['canonical', 'original'])
  assert.equal(Buffer.from(artifact.parts[1].dataBase64, 'base64').toString('utf16le'), original)
  assert.equal(artifact.parts[1].byteLength, bytes.byteLength)
  assert.match(artifact.parts[1].sha256, /^[a-f0-9]{64}$/)
})

test('historical numeric original roles load without rewriting immutable source bytes or manifests', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['旧来源兼容'])
    const [item] = await connection.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [Number(group.insertId), '整理正文'])
    const bytes = Buffer.from('  原文\r\n**符号**  ', 'utf16le')
    const artifact = normalizeSourceArtifact({ parts: [{ mimeType: 'text/plain', role: 'original', dataBase64: bytes.toString('base64'), byteLength: bytes.length }] }, '整理正文')
    artifact.parts[1].role = 0
    const json = JSON.stringify(artifact)
    const manifest = createHash('sha256').update(json).digest('hex')
    await connection.execute('INSERT INTO material_source_artifacts (item_id, revision, source_kind, primary_mime_type, manifest_sha256, artifact_json) VALUES (?, 1, ?, ?, ?, ?)', [Number(item.insertId), artifact.sourceKind, artifact.primaryMimeType, manifest, json])
    const loaded = await loadLatestMaterialSourceArtifact(connection, Number(item.insertId))
    assert.equal(loaded.integrityVerified, true)
    assert.equal(loaded.parts[1].role, 'original')
    assert.equal(loaded.parts[1].dataBase64, bytes.toString('base64'))
    const [[stored]] = await connection.query('SELECT artifact_json, manifest_sha256 FROM material_source_artifacts WHERE item_id = ?', [Number(item.insertId)])
    assert.equal(stored.artifact_json, json)
    assert.equal(stored.manifest_sha256, manifest)
  } finally { await connection.end() }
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
    const archiveEntries = new Map()
    const externalized = await loadMaterialSourceArtifactBackup(connection, {
      addArtifact: async (artifactPath, content) => archiveEntries.set(artifactPath, content),
    })
    const sourceReferences = externalized.artifactsByItemId.get(itemId)
    assert.equal(sourceReferences[0].parts, undefined)
    assert.match(sourceReferences[0].artifactPath, /^source-artifacts\//)
    const [externalCopy] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
      [Number(group.insertId), exact],
    )
    await restoreMaterialSourceArtifactBackup(connection, Number(externalCopy.insertId), sourceReferences, exact, {
      readArtifactJson: async (reference) => archiveEntries.get(reference.artifactPath).toString('utf8'),
    })
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, Number(externalCopy.insertId))), exact)
    const [columns] = await connection.query('PRAGMA table_info(import_items)')
    assert.equal(columns.some((column) => column.name === 'source_artifact_json'), true)
  } finally {
    await connection.end()
  }
})

test('existing materials receive an immutable source baseline on upgrade', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS.filter((migration) => migration.version < 59))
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
      MAX_IMAGES_PER_MATERIAL: 2000,
      MAX_IMAGE_UPLOADS_PER_REQUEST: 200,
      actorLabel: () => 'test',
      appData: async () => ({}),
      assetStoredPaths: () => [],
      clearMediaRuntimeCaches: () => undefined,
      decodeImageUpload: (image) => image,
      extractTags: () => [],
      itemGroupId: async (conn, id) => {
        const [rows] = await conn.execute('SELECT group_id FROM material_items WHERE id = ? AND deleted_at IS NULL', [id])
        if (!rows[0]) throw new Error('素材不存在')
        return Number(rows[0].group_id)
      },
      loadMaterialSnapshots: snapshots,
      materialItemType: (text, imageCount) => imageCount ? (text ? 'mixed' : 'image') : 'text',
      materialTitleFromNames: (title, text) => title ?? text.slice(0, 100),
      normalizeTags: (tags) => tags,
      normalizedWeight: (value) => Number(value) || 1,
      parseJsonObject: (value) => {
        try { return JSON.parse(value ?? '{}') } catch { return {} }
      },
      parseLines: (value) => `${value}`.split(/\r?\n/).filter(Boolean),
      removeMaterialFiles: async () => undefined,
      removeUnreferencedMaterialFiles: async () => undefined,
      sha256: (value) => createHash('sha256').update(value).digest('hex'),
      sourceDeviceLabel: () => 'test',
      syncItemTags: async () => undefined,
      syncItemTagsBatch: async () => undefined,
      uniquePositiveIds: (values) => [...new Set(values.map(Number).filter((value) => value > 0))],
      withConfiguredConn: (handler) => handler(connection),
      writeDataVersion: async () => undefined,
      writeDataVersions: async () => undefined,
      writeOperationJournal: async () => undefined,
    })

    await repository.add_items({ groupId, rawText: 'first', autoDeduplicate: false }, {})
    const [items] = await connection.execute('SELECT id FROM material_items WHERE group_id = ?', [groupId])
    const itemId = Number(items[0].id)
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, itemId)), 'first')

    const replacement = await repository.batch_replace_items({ ids: [itemId], groupId, findText: 'first', replaceText: 'next' }, {})
    assert.deepEqual({ checked: replacement.checkedCount, updated: replacement.updatedCount }, { checked: 1, updated: 1 })
    const latest = await loadLatestMaterialSourceArtifact(connection, itemId)
    assert.equal(sourceArtifactCanonicalText(latest), 'next')
    assert.equal(latest.revision, 2)
    await connection.execute('UPDATE material_items SET tags_json = ? WHERE id = ?', [JSON.stringify(['手动标签']), itemId])

    const complexResult = await repository.update_complex_item({
      id: itemId,
      title: '并发安全更新',
      text: 'complex next',
      enabled: true,
      weight: 1,
      keepAssetIds: [],
      newImages: [],
      autoDeduplicate: false,
      expectedRevision: 2,
      requestId: 'complex-request-0001',
    }, {})
    assert.equal(complexResult.revision, 3)
    const retriedComplexResult = await repository.update_complex_item({
      id: itemId,
      title: '并发安全更新',
      text: 'complex next',
      enabled: true,
      weight: 1,
      keepAssetIds: [],
      newImages: [],
      autoDeduplicate: false,
      expectedRevision: 2,
      requestId: 'complex-request-0001',
    }, {})
    assert.equal(retriedComplexResult.revision, 3)
    await assert.rejects(repository.update_complex_item({
      id: itemId,
      title: '过期更新',
      text: 'stale value',
      enabled: true,
      weight: 1,
      keepAssetIds: [],
      newImages: [],
      autoDeduplicate: false,
      expectedRevision: 2,
      requestId: 'complex-request-0002',
    }, {}), (error) => error?.code === 'REVISION_CONFLICT')
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, itemId)), 'complex next')
    const [tagged] = await connection.execute('SELECT tags_json FROM material_items WHERE id = ?', [itemId])
    assert.deepEqual(JSON.parse(tagged[0].tags_json), ['手动标签'])
    const clearTags = { id: itemId, title: '并发安全更新', text: 'complex next', tags: [], enabled: true,
      weight: 1, keepAssetIds: [], newImages: [], autoDeduplicate: false, expectedRevision: 3, requestId: 'complex-tags-clear-0001' }
    assert.equal((await repository.update_complex_item(clearTags, {})).revision, 4)
    const [cleared] = await connection.execute('SELECT tags_json FROM material_items WHERE id = ?', [itemId])
    assert.deepEqual(JSON.parse(cleared[0].tags_json), [])
    assert.equal((await repository.update_complex_item(clearTags, {})).revision, 4)
    await assert.rejects(repository.update_complex_item({ ...clearTags, tags: ['复习'] }, {}), /不同内容/)
    await assert.rejects(repository.update_complex_item({ ...clearTags, tags: '复习' }, {}), /标签格式/)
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
