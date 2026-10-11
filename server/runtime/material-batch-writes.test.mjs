import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { writeDataVersion, writeDataVersions } from './operation-journal.mjs'
import { appendMaterialOriginalSources, insertMaterialSourceArtifacts, loadLatestMaterialSourceArtifact, loadMaterialSourceArtifactBackup, restoreMaterialSourceArtifactBackup, sourceArtifactCanonicalText } from './source-artifacts.mjs'
import { updateColumnById, updateSortOrderById } from '../utils/sql-batch.mjs'

// 中文注释：素材写入路径已从「循环里逐条 UPDATE」改为按批次 CASE 写入，这里锁定批量与逐条的等价语义：
// 每行必须拿到属于自己的值，批次外的行必须保持原样。

async function openMigratedConnection() {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
  return connection
}

function materialsRepositoryHarness(connection, tagAssignments, overrides = {}) {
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
  return createMaterialsRepository({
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
    syncItemTagsBatch: async (_conn, assignments) => { tagAssignments.push(...assignments) },
    uniquePositiveIds: (values) => [...new Set(values.map(Number).filter((value) => value > 0))],
    withConfiguredConn: (handler) => handler(connection),
    writeDataVersion: async () => undefined,
    writeDataVersions: async () => undefined,
    writeOperationJournal: async () => undefined,
    ...overrides,
  })
}

test('clipboard client outcomes map same-batch and existing duplicates, and replay survives later changes', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['剪贴板批次'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: (value) => JSON.stringify(value), mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const first = await repository.add_complex_items({ groupId, autoDeduplicate: true, entries: [{ clientId: 'existing', title: '已存', text: '旧正文', images: [] }] }, {})
    const oldId = first.outcomes[0].itemId
    const [[clipboard]] = await connection.query('SELECT scope_uid FROM clipboard_states WHERE id = 1')
    const payload = { groupId, clipboardScope: clipboard.scope_uid, autoDeduplicate: true, requestId: 'clipboard-batch-123', entries: [
      { clientId: 'one', title: '一', text: '新正文', images: [] },
      { clientId: 'two', title: '二', text: '新正文', images: [] },
      { clientId: 'three', title: '三', text: '旧正文', images: [] },
    ] }
    const saved = await repository.add_complex_items(payload, {})
    assert.deepEqual(saved.outcomes.map((item) => item.status), ['saved', 'duplicate', 'duplicate'])
    assert.equal(saved.outcomes[0].itemId, saved.outcomes[1].itemId)
    assert.equal(saved.outcomes[2].itemId, oldId)
    // 超时重试必须返回原来的已保存状态，不能把此前成功的第一条改报成重复。
    await connection.execute('UPDATE material_items SET value = ? WHERE id = ?', ['后续编辑', saved.outcomes[0].itemId])
    const replayed = await repository.add_complex_items(payload, {})
    assert.deepEqual(replayed.outcomes, saved.outcomes)
    assert.deepEqual(replayed.insertedIds, saved.insertedIds)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ?', [groupId])
    assert.equal(Number(count.total), 2)
    await assert.rejects(repository.add_complex_items({ ...payload, entries: [{ ...payload.entries[0], text: '另一个正文' }] }, {}), /不同内容使用/)
    const duplicateOnly = { groupId, autoDeduplicate: true, requestId: 'clipboard-duplicates-123', entries: [{ clientId: 'last', text: '旧正文', images: [] }] }
    const duplicateResult = await repository.add_complex_items(duplicateOnly, {})
    assert.deepEqual((await repository.add_complex_items(duplicateOnly, {})).outcomes, duplicateResult.outcomes)
    assert.equal(duplicateResult.outcomes[0].itemId, oldId)
    await connection.execute('UPDATE clipboard_states SET scope_uid = ? WHERE id = 1', ['another-dataset'])
    await assert.rejects(repository.add_complex_items(payload, {}), /工作区已更换/)
  } finally { await connection.end() }
})

test('clipboard retries survive later library schema changes and deletion, while source changes are rejected', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['剪贴板重试'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: (value) => JSON.stringify(value), mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const [[clipboard]] = await connection.query('SELECT scope_uid FROM clipboard_states WHERE id = 1')
    const originalBytes = Buffer.from('最初复制的 **内容**', 'utf16le')
    const sourceArtifact = { schemaVersion: 1, sourceKind: 'clipboard', captureMode: 'browser-read', capturedAt: new Date().toISOString(), parts: [{ role: 'original', mimeType: 'text/plain', encoding: 'utf-16le-code-units', dataBase64: originalBytes.toString('base64'), byteLength: originalBytes.length }] }
    const payload = { groupId, clipboardScope: clipboard.scope_uid, autoDeduplicate: true, requestId: 'clipboard-schema-retry', entries: [{ clientId: 'original', text: '整理后的内容', images: [], sourceArtifact }] }
    const saved = await repository.add_complex_items(payload, {})
    await connection.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = ?', [JSON.stringify({ fields: [{ id: 'new', name: '新增必填', type: 'text', required: true }] }), groupId])
    assert.deepEqual((await repository.add_complex_items(payload, {})).outcomes, saved.outcomes)
    const artifact = await loadLatestMaterialSourceArtifact(connection, saved.outcomes[0].itemId)
    assert.equal(artifact.parts.find((part) => part.role === 'original').dataBase64, originalBytes.toString('base64'))
    await connection.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [groupId])
    assert.deepEqual((await repository.add_complex_items(payload, {})).outcomes, saved.outcomes)
    const changedSource = structuredClone(payload)
    changedSource.entries[0].sourceArtifact.parts[0].dataBase64 = Buffer.from('另一份原文', 'utf16le').toString('base64')
    await assert.rejects(repository.add_complex_items(changedSource, {}), /不同内容使用/)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ?', [groupId])
    assert.equal(Number(count.total), 1)
  } finally { await connection.end() }
})

test('clipboard deduplication retains new raw formats on the existing material and retry adds no revisions', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['重复原文保留'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: (value) => JSON.stringify(value), mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const [[clipboard]] = await connection.query('SELECT scope_uid FROM clipboard_states WHERE id = 1')
    const source = (raw, mimeType) => {
      const bytes = Buffer.from(raw)
      return { schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt: new Date().toISOString(), primaryMimeType: mimeType, files: [], parts: [{ role: 'original', encoding: 'binary', mimeType, dataBase64: bytes.toString('base64'), byteLength: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }] }
    }
    const initial = await repository.add_complex_items({ groupId, autoDeduplicate: true, entries: [{ clientId: 'original', title: '保留标题', text: '同一个正文', images: [] }] }, {})
    const itemId = initial.outcomes[0].itemId
    const payload = { groupId, clipboardScope: clipboard.scope_uid, autoDeduplicate: true, requestId: 'clipboard-original-formats', entries: [
      { clientId: 'rtf', title: '不覆盖标题', text: '同一个正文', images: [], sourceArtifact: source('{\\rtf1 original}', 'text/rtf') },
      { clientId: 'html', text: '同一个正文', images: [], sourceArtifact: source('<p>original</p>', 'text/html') },
    ] }
    const saved = await repository.add_complex_items(payload, {})
    assert.ok(saved.outcomes.every((outcome) => outcome.status === 'duplicate' && outcome.itemId === itemId))
    const retained = await loadLatestMaterialSourceArtifact(connection, itemId)
    assert.equal(retained.schemaVersion, 2)
    assert.deepEqual(retained.parts.filter((part) => part.role === 'original').map((part) => part.mimeType), ['text/rtf', 'text/html'])
    assert.equal(sourceArtifactCanonicalText(retained), '同一个正文')
    const [[item]] = await connection.query('SELECT title, value FROM material_items WHERE id = ?', [itemId])
    assert.deepEqual(item, { title: '保留标题', value: '同一个正文' })
    assert.deepEqual((await repository.add_complex_items(payload, {})).outcomes, saved.outcomes)
    assert.equal((await loadLatestMaterialSourceArtifact(connection, itemId)).revision, retained.revision)
    const malformed = { ...payload, requestId: 'clipboard-bad-original', entries: [{ ...payload.entries[0], sourceArtifact: source('malformed', 'text/rtf') }] }
    malformed.entries[0].sourceArtifact.parts[0].sha256 = '0'.repeat(64)
    await assert.rejects(repository.add_complex_items(malformed, {}), /完整性校验失败/)
    assert.equal((await loadLatestMaterialSourceArtifact(connection, itemId)).revision, retained.revision)
  } finally { await connection.end() }
})

test('same clipboard batch keeps raw formats from duplicates of newly inserted material', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['同批重复原文'])
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: (value) => JSON.stringify(value), mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const [[clipboard]] = await connection.query('SELECT scope_uid FROM clipboard_states WHERE id = 1')
    const entries = ['rtf', 'html'].map((format) => {
      const bytes = Buffer.from(`original-${format}`)
      return { clientId: format, text: '新正文', images: [], sourceArtifact: { schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt: new Date().toISOString(), files: [], parts: [{ role: 'original', encoding: 'binary', mimeType: `text/${format}`, dataBase64: bytes.toString('base64'), byteLength: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }] } }
    })
    const saved = await repository.add_complex_items({ groupId: Number(group.insertId), clipboardScope: clipboard.scope_uid, autoDeduplicate: true, requestId: 'same-batch-raw-sources', entries }, {})
    assert.deepEqual(saved.outcomes.map((outcome) => outcome.status), ['saved', 'duplicate'])
    const artifact = await loadLatestMaterialSourceArtifact(connection, saved.outcomes[0].itemId)
    assert.deepEqual(artifact.parts.filter((part) => part.role === 'original').map((part) => part.mimeType), ['text/rtf', 'text/html'])
    assert.equal(artifact.integrityVerified, true)
  } finally { await connection.end() }
})

test('image duplicates retain original file aliases at their asset position through backup restoration', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['图片原名'])
    const [item] = await connection.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [Number(group.insertId), '图片正文'])
    const itemId = Number(item.insertId)
    const sha256 = createHash('sha256').update('image-bytes').digest('hex')
    const file = { sortOrder: 0, fileName: '原图.png', mimeType: 'image/png', byteLength: 11, sha256 }
    const source = { schemaVersion: 1, sourceKind: 'clipboard', captureMode: 'paste-event', parts: [], files: [file] }
    const assets = [{ sortOrder: 0, fileName: '原图.png', mimeType: 'image/png', fileSize: 11, contentHash: sha256 }]
    await insertMaterialSourceArtifacts(connection, [{ itemId, source, canonicalText: '图片正文', assets }])
    const duplicate = { ...source, files: [{ ...file, fileName: '重新复制.png', lastModified: 123 }] }
    await appendMaterialOriginalSources(connection, [{ itemId, source: duplicate, canonicalText: '图片正文', assets }])
    const retained = await loadLatestMaterialSourceArtifact(connection, itemId)
    assert.deepEqual(retained.files.map((entry) => [entry.fileName, entry.sortOrder]), [['原图.png', 0], ['重新复制.png', 0]])
    await appendMaterialOriginalSources(connection, [{ itemId, source: duplicate, canonicalText: '图片正文', assets }])
    assert.equal((await loadLatestMaterialSourceArtifact(connection, itemId)).revision, retained.revision)
    await assert.rejects(appendMaterialOriginalSources(connection, [{ itemId, source: { ...duplicate, files: [{ ...file, fileName: '超出容量.png' }] }, canonicalText: '图片正文', assets }], { maxBytes: Buffer.byteLength(JSON.stringify(retained)) }), /容量已达上限/)
    assert.equal((await loadLatestMaterialSourceArtifact(connection, itemId)).revision, retained.revision)
    const files = new Map()
    const backup = await loadMaterialSourceArtifactBackup(connection, { addArtifact: async (name, data) => files.set(name, data) })
    const [copy] = await connection.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [Number(group.insertId), '图片正文'])
    const copyId = Number(copy.insertId)
    await connection.execute('INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [copyId, 'image', '原图.png', 'fixture.png', 'image/png', 11, sha256, 0])
    await restoreMaterialSourceArtifactBackup(connection, copyId, backup.artifactsByItemId.get(itemId), '图片正文', { readArtifactJson: async (reference) => files.get(reference.artifactPath).toString('utf8') })
    assert.deepEqual((await loadLatestMaterialSourceArtifact(connection, copyId)).files, retained.files)
  } finally { await connection.end() }
})

test('clipboard saves reject a library archived after the client loaded it without affecting legacy callers', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name, archived) VALUES (?, ?)', ['已归档目标', 1])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: (value) => JSON.stringify(value), mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const [[clipboard]] = await connection.query('SELECT scope_uid FROM clipboard_states WHERE id = 1')
    const payload = { groupId, clipboardScope: clipboard.scope_uid, requestId: 'clipboard-archived-group', autoDeduplicate: true, entries: [{ clientId: 'one', text: '待保存内容', images: [] }] }
    await assert.rejects(repository.add_complex_items(payload, {}), /素材库已归档/)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ?', [groupId])
    assert.equal(Number(count.total), 0)
    const legacy = await repository.add_complex_items({ groupId, entries: [{ text: '原有调用', images: [] }] }, {})
    assert.equal(legacy.insertedIds.length, 1)
  } finally { await connection.end() }
})

test('batch replacement gives every row its own value instead of the last one in the batch', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['批量替换'])
    const groupId = Number(group.insertId)
    const tagAssignments = []
    const repository = materialsRepositoryHarness(connection, tagAssignments)

    await repository.add_items({
      groupId,
      rawText: 'alpha-one\nalpha-two\nalpha-three\nkeep-me',
      autoDeduplicate: false,
    }, {})
    const [created] = await connection.query(
      'SELECT id, value, content_hash FROM material_items WHERE group_id = ? ORDER BY id ASC',
      [groupId],
    )
    assert.equal(created.length, 4)
    const targetIds = created.slice(0, 3).map((row) => Number(row.id))
    const untouched = created[3]

    // 只观察替换阶段的标签同步，忽略新增素材时产生的那批。
    tagAssignments.length = 0
    await repository.batch_replace_items({
      ids: targetIds,
      groupId,
      findText: 'alpha',
      replaceText: 'beta',
    }, {})

    const [rows] = await connection.query(
      'SELECT id, value, content_hash, revision FROM material_items WHERE group_id = ? ORDER BY id ASC',
      [groupId],
    )
    // 每行拿到自己的替换结果，而不是整批写成同一个值。
    assert.deepEqual(rows.slice(0, 3).map((row) => row.value), ['beta-one', 'beta-two', 'beta-three'])
    assert.deepEqual(rows.slice(0, 3).map((row) => Number(row.revision)), [2, 2, 2])
    // content_hash 由数据库按各自新正文重算，三行必须互不相同。
    const hashes = rows.slice(0, 3).map((row) => row.content_hash)
    assert.equal(new Set(hashes).size, 3)
    for (const hash of hashes) assert.match(`${hash}`, /^[a-f0-9]{64}$/)
    // 未选中的素材不受批量语句影响。
    const keep = rows[3]
    assert.equal(keep.value, untouched.value)
    assert.equal(keep.content_hash, untouched.content_hash)
    assert.equal(Number(keep.revision), 1)

    // 标签同步改为一次批量调用，且覆盖全部被改动的素材。
    assert.deepEqual(tagAssignments.map((assignment) => assignment.itemId), targetIds)
    for (const assignment of tagAssignments) assert.equal(assignment.targetType, 'material')

    // 每条素材各自追加一条来源工件修订，正文与替换结果一致。
    for (const row of rows.slice(0, 3)) {
      const artifact = await loadLatestMaterialSourceArtifact(connection, Number(row.id))
      assert.equal(artifact.revision, 2)
      assert.equal(sourceArtifactCanonicalText(artifact), row.value)
    }
  } finally {
    await connection.end()
  }
})

test('batch replacement skips rows whose text does not match and reports the real count', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['部分命中'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [])

    await repository.add_items({ groupId, rawText: 'hit-one\nmiss\nhit-two', autoDeduplicate: false }, {})
    const [created] = await connection.query(
      'SELECT id FROM material_items WHERE group_id = ? ORDER BY id ASC',
      [groupId],
    )
    const ids = created.map((row) => Number(row.id))

    const result = await repository.batch_replace_items({ ids, groupId, findText: 'hit', replaceText: 'done' }, {})

    assert.match(result.message, /已替换 2 条素材/)
    const [rows] = await connection.query(
      'SELECT value, revision FROM material_items WHERE group_id = ? ORDER BY id ASC',
      [groupId],
    )
    assert.deepEqual(rows.map((row) => row.value), ['done-one', 'miss', 'done-two'])
    // 未命中的素材不应被卷进批次而虚增 revision。
    assert.deepEqual(rows.map((row) => Number(row.revision)), [2, 1, 2])
  } finally {
    await connection.end()
  }
})

test('batch replacement writes exact before/after versions in bounded SQL batches', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['版本批写'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { writeDataVersion, writeDataVersions })
    const values = Array.from({ length: 500 }, (_entry, index) => `before-${index}`)
    await repository.add_items({ groupId, rawText: values.join('\n'), autoDeduplicate: false }, {})
    const [created] = await connection.query(
      'SELECT id FROM material_items WHERE group_id = ? ORDER BY id ASC',
      [groupId],
    )
    const ids = created.map((row) => Number(row.id))

    const statements = []
    const rawQuery = connection.query.bind(connection)
    connection.query = async (sql, params) => {
      statements.push(`${sql}`.replace(/\s+/g, ' ').trim())
      return rawQuery(sql, params)
    }
    await repository.batch_replace_items({
      ids,
      groupId,
      findText: 'before',
      replaceText: 'after',
    }, {})
    connection.query = rawQuery

    const versionInserts = statements.filter((sql) => sql.startsWith('INSERT INTO data_versions'))
    const versionCleanupDeletes = statements.filter((sql) => sql.startsWith('DELETE FROM data_versions'))
    // 500 条版本应按 helper 的 100 条分片写入，不得回退为 500 次单行 SQL。
    assert.equal(versionInserts.length, 5)
    // 批写仍需保持每 100 条触发一次有界清理，不能因合并 INSERT 而积压过期版本。
    assert.equal(versionCleanupDeletes.length, 5)
    const [versions] = await connection.query(
      `SELECT target_id, before_json, after_json
       FROM data_versions WHERE action = 'batch_replace_items' ORDER BY target_id ASC`,
    )
    assert.equal(versions.length, 500)
    for (const [index, version] of versions.entries()) {
      assert.equal(Number(version.target_id), ids[index])
      assert.equal(JSON.parse(version.before_json).value, `before-${index}`)
      assert.equal(JSON.parse(version.after_json).value, `after-${index}`)
    }
  } finally {
    await connection.end()
  }
})

test('batch column write keeps per-row values and honours the scope column', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['批量写列'])
    const groupId = Number(group.insertId)
    const [first] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
      [groupId, 'first'],
    )
    const [second] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
      [groupId, 'second'],
    )
    const firstId = Number(first.insertId)
    const secondId = Number(second.insertId)

    const written = await updateColumnById(connection, {
      table: 'material_items',
      column: 'title',
      entries: [[firstId, '标题一'], [secondId, '标题二']],
    })
    assert.equal(written, 2)
    const [titled] = await connection.query(
      'SELECT id, title FROM material_items WHERE id IN (?, ?) ORDER BY id ASC',
      [firstId, secondId],
    )
    assert.deepEqual(titled.map((row) => row.title), ['标题一', '标题二'])

    // 资产排序批量写入，并且 scopeColumn 能挡住不属于该素材的行。
    const insertAsset = async (itemId, fileName) => {
      const [asset] = await connection.execute(
        `INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, sort_order)
         VALUES (?, 'image', ?, ?, 'image/png', 1, ?, 99)`,
        [itemId, fileName, `/tmp/${fileName}`, createHash('sha256').update(fileName).digest('hex')],
      )
      return Number(asset.insertId)
    }
    const ownAssets = [await insertAsset(firstId, 'a.png'), await insertAsset(firstId, 'b.png')]
    const foreignAsset = await insertAsset(secondId, 'c.png')

    await updateSortOrderById(connection, {
      table: 'material_assets',
      ids: [...ownAssets, foreignAsset],
      scopeColumn: 'item_id',
      scopeValue: firstId,
    })

    const [assets] = await connection.query(
      'SELECT id, item_id, sort_order FROM material_assets ORDER BY id ASC',
      [],
    )
    assert.deepEqual(assets.filter((row) => Number(row.item_id) === firstId).map((row) => Number(row.sort_order)), [0, 1])
    // 归属其他素材的资产被 scopeColumn 挡下，保持原值。
    assert.equal(Number(assets.find((row) => Number(row.id) === foreignAsset).sort_order), 99)
  } finally {
    await connection.end()
  }
})

test('batched source artifacts keep an independent revision sequence per item', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['工件批量'])
    const groupId = Number(group.insertId)
    const ids = []
    for (const value of ['one', 'two']) {
      const [item] = await connection.execute(
        "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
        [groupId, value],
      )
      ids.push(Number(item.insertId))
    }

    await insertMaterialSourceArtifacts(connection, ids.map((itemId, index) => ({
      itemId,
      source: null,
      canonicalText: `first-${index}`,
    })))
    await insertMaterialSourceArtifacts(connection, ids.map((itemId, index) => ({
      itemId,
      source: null,
      canonicalText: `second-${index}`,
    })))

    for (const [index, itemId] of ids.entries()) {
      const artifact = await loadLatestMaterialSourceArtifact(connection, itemId)
      // 两个素材各自从 1 递增到 2，不会共用一个全局序号。
      assert.equal(artifact.revision, 2)
      assert.equal(sourceArtifactCanonicalText(artifact), `second-${index}`)
    }

    // 同一素材在同一批里出现多次时，修订号继续递增而不是互相覆盖。
    await insertMaterialSourceArtifacts(connection, [
      { itemId: ids[0], source: null, canonicalText: 'third' },
      { itemId: ids[0], source: null, canonicalText: 'fourth' },
    ])
    const artifact = await loadLatestMaterialSourceArtifact(connection, ids[0])
    assert.equal(artifact.revision, 4)
    assert.equal(sourceArtifactCanonicalText(artifact), 'fourth')
  } finally {
    await connection.end()
  }
})
