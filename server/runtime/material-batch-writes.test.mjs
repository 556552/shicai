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

test('ordinary complex receipts survive required-field changes and library deletion without rewriting', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['临时素材回执'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: JSON.stringify, mergedTagsJson: () => '[]' })
    const payload = { groupId, autoDeduplicate: false, requestId: 'temporary-schema-receipt', entries: [{ clientId: 'temporary-1', title: '临时标题', text: '临时正文', images: [] }] }
    const saved = await repository.add_complex_items(payload, {})
    await connection.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = ?', [JSON.stringify({ fields: [{ id: 'new', name: '新增必填', type: 'text', required: true }] }), groupId])
    assert.deepEqual(await repository.add_complex_items(payload, {}), saved)
    await connection.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [groupId])
    assert.deepEqual(await repository.add_complex_items(payload, {}), saved)
    await assert.rejects(repository.add_complex_items({ ...payload, entries: [{ ...payload.entries[0], title: '更改标题' }] }, {}), /不同内容使用/)
    await assert.rejects(repository.add_complex_items({ ...payload, autoDeduplicate: true }, {}), /不同内容使用/)
    await assert.rejects(repository.add_complex_items({ ...payload, groupId: groupId + 1 }, {}), /不同内容使用/)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ?', [groupId])
    assert.equal(Number(count.total), 1)
  } finally { await connection.end() }
})

test('ordinary complex retry rechecks a receipt after acquiring the library lock', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['并发回执确认'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: JSON.stringify, mergedTagsJson: () => '[]' })
    const payload = { groupId, autoDeduplicate: false, requestId: 'concurrent-complex-receipt', entries: [{ clientId: 'one', text: '原批次', images: [] }] }
    const saved = await repository.add_complex_items(payload, {})
    await connection.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = ?', [JSON.stringify({ fields: [{ id: 'new', name: '新增必填', type: 'text', required: true }] }), groupId])
    const execute = connection.execute.bind(connection)
    const begin = connection.beginTransaction.bind(connection)
    let began = false
    let receiptReads = 0
    connection.beginTransaction = async () => { began = true; return begin() }
    connection.execute = async (sql, values) => {
      if (sql.startsWith('SELECT result_json FROM material_batch_receipts')) {
        receiptReads += 1
        // 模拟首次请求尚未提交：早读必须在事务外，库锁之后的复查才能见到回执。
        if (receiptReads === 1) { assert.equal(began, false); return [[]] }
        assert.equal(began, true)
      }
      return execute(sql, values)
    }
    assert.deepEqual(await repository.add_complex_items(payload, {}), saved)
    assert.equal(receiptReads, 2)
  } finally { await connection.end() }
})

test('ordinary complex retries retain legacy unwrapped receipts and reject changed requests', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['旧格式回执'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: JSON.stringify, mergedTagsJson: () => '[]' })
    const payload = { groupId, autoDeduplicate: false, requestId: 'legacy-complex-receipt', entries: [{ clientId: 'legacy-1', title: '旧标题', text: '旧正文', images: [] }] }
    const saved = await repository.add_complex_items(payload, {})
    // 旧版仅存归一化摘要与原结果；仍按旧摘要校验，不能把同编号不同内容当成成功。
    const legacyResult = { ...saved }; delete legacyResult.data
    await connection.execute('UPDATE material_batch_receipts SET result_json = ? WHERE request_id = ?', [JSON.stringify(legacyResult), payload.requestId])
    assert.deepEqual(await repository.add_complex_items(payload, {}), saved)
    await assert.rejects(repository.add_complex_items({ ...payload, entries: [{ ...payload.entries[0], text: '不同正文' }] }, {}), /不同内容使用/)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ?', [groupId])
    assert.equal(Number(count.total), 1)
  } finally { await connection.end() }
})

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

test('line additions replay complete receipts after edits or deletion and reject changed requests', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['按行回执'])
    const groupId = Number(group.insertId)
    let journalWrites = 0
    const repository = materialsRepositoryHarness(connection, [], { writeOperationJournal: async () => { journalWrites += 1 } })
    const payload = { groupId, rawText: '1\n2\n2', autoDeduplicate: true, requestId: 'line-receipt-123' }
    const saved = await repository.add_items(payload, {})
    assert.equal(saved.insertedIds.length, 2)
    assert.deepEqual(saved.insertedValues, ['1', '2'])
    await connection.execute('UPDATE material_items SET value = ? WHERE id = ?', ['编辑后的内容', saved.insertedIds[0]])
    await connection.execute('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [saved.insertedIds[1]])
    assert.deepEqual(await repository.add_items(payload, {}), saved)
    assert.equal(journalWrites, 1)
    await assert.rejects(repository.add_items({ ...payload, rawText: '3' }, {}), /不同内容使用/)
    await assert.rejects(repository.add_items({ ...payload, autoDeduplicate: false }, {}), /不同内容使用/)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ?', [groupId])
    assert.equal(Number(count.total), 2)
    const [[receipt]] = await connection.query('SELECT result_json FROM material_batch_receipts WHERE request_id = ?', [payload.requestId])
    assert.deepEqual(JSON.parse(receipt.result_json).insertedIds, saved.insertedIds)
  } finally { await connection.end() }
})

test('line additions save duplicate-only receipts and honor disabled deduplication', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['按行去重开关'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [])
    const original = await repository.add_items({ groupId, rawText: 'A', autoDeduplicate: true }, {})
    const duplicatePayload = { groupId, rawText: 'A\nA', autoDeduplicate: true, requestId: 'line-duplicate-123' }
    const duplicate = await repository.add_items(duplicatePayload, {})
    assert.deepEqual(duplicate.insertedIds, [])
    await connection.execute('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [original.insertedIds[0]])
    assert.deepEqual(await repository.add_items(duplicatePayload, {}), duplicate)
    const repeated = { groupId, rawText: 'A\nA', autoDeduplicate: false, requestId: 'line-repeat-123' }
    const saved = await repository.add_items(repeated, {})
    assert.equal(saved.insertedIds.length, 2)
    assert.deepEqual(saved.insertedValues, ['A', 'A'])
    assert.deepEqual(await repository.add_items(repeated, {}), saved)
    const again = await repository.add_items({ ...repeated, requestId: 'line-repeat-456' }, {})
    assert.equal(again.insertedIds.length, 2)
  } finally { await connection.end() }
})

test('complex pure text deduplicates line additions with correct clipboard outcomes, sources and retry receipts', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['反向跨入口去重'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (title, text) => title || text, materialValue: (text) => text, jsonText: JSON.stringify, mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const original = await repository.add_items({ groupId, rawText: '1', autoDeduplicate: true }, {})
    const itemId = original.insertedIds[0]
    const [[clipboard]] = await connection.query('SELECT scope_uid FROM clipboard_states WHERE id = 1')
    const raw = Buffer.from('{\\rtf1 1}')
    const sourceArtifact = { schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', primaryMimeType: 'text/rtf', files: [], parts: [{ role: 'original', encoding: 'binary', mimeType: 'text/rtf', dataBase64: raw.toString('base64'), byteLength: raw.length, sha256: createHash('sha256').update(raw).digest('hex') }] }
    const payload = { groupId, clipboardScope: clipboard.scope_uid, autoDeduplicate: true, requestId: 'reverse-complex-dedup-123', entries: [
      { clientId: 'complex', title: '不覆盖原标题', text: '1', images: [] },
      { clientId: 'clipboard', text: '1', images: [], sourceArtifact },
    ] }
    const saved = await repository.add_complex_items(payload, {})
    assert.deepEqual(saved.insertedIds, [])
    assert.deepEqual(saved.outcomes, [{ clientId: 'complex', status: 'duplicate', itemId }, { clientId: 'clipboard', status: 'duplicate', itemId }])
    const retained = await loadLatestMaterialSourceArtifact(connection, itemId)
    assert.equal(sourceArtifactCanonicalText(retained), '1')
    assert.equal(retained.parts.find((part) => part.role === 'original').dataBase64, raw.toString('base64'))
    assert.equal(retained.integrityVerified, true)
    const [[originalItem]] = await connection.query('SELECT title, value FROM material_items WHERE id = ?', [itemId])
    assert.deepEqual(originalItem, { title: null, value: '1' })
    assert.deepEqual((await repository.add_complex_items(payload, {})).outcomes, saved.outcomes)
    assert.equal((await loadLatestMaterialSourceArtifact(connection, itemId)).revision, retained.revision)

    // 关闭去重仍保留已存在的内容和同一批的重复行，不借兼容哈希改变保存策略。
    const repeated = { groupId, autoDeduplicate: false, requestId: 'reverse-complex-repeat-123', entries: [{ clientId: 'one', text: '1', images: [] }, { clientId: 'two', text: '1', images: [] }] }
    const kept = await repository.add_complex_items(repeated, {})
    assert.equal(kept.insertedIds.length, 2)
    assert.deepEqual(kept.insertedValues, ['1', '1'])
    assert.deepEqual(kept.outcomes.map((outcome) => outcome.status), ['saved', 'saved'])
    assert.ok(kept.insertedIds.every((id) => id !== itemId))
    assert.notEqual(kept.outcomes[0].itemId, kept.outcomes[1].itemId)
    assert.deepEqual((await repository.add_complex_items(repeated, {})).outcomes, kept.outcomes)
    // 原记录后续变化后，重复回执仍指向最初匹配的按行记录；重试不追加原文修订。
    await connection.execute('UPDATE material_items SET value = ? WHERE id = ?', ['后续编辑', itemId])
    assert.deepEqual((await repository.add_complex_items(payload, {})).outcomes, saved.outcomes)
    assert.equal((await loadLatestMaterialSourceArtifact(connection, itemId)).revision, retained.revision)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ?', [groupId])
    assert.equal(Number(count.total), 3)
  } finally { await connection.end() }
})

test('complex pure text aliases keep hash lookup batches bounded', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['反向去重查询上限'])
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (_title, text) => text, materialValue: (text) => text, jsonText: JSON.stringify, mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const counts = []
    const query = connection.query.bind(connection)
    connection.query = async (sql, params) => {
      if (sql.includes('SELECT id, content_hash FROM material_items')) counts.push(params.length - 1)
      return query(sql, params)
    }
    await repository.add_complex_items({ groupId: Number(group.insertId), autoDeduplicate: true, entries: Array.from({ length: 501 }, (_entry, index) => ({ text: String(index), images: [] })) }, {})
    assert.deepEqual(counts, [1000, 2])
  } finally { await connection.end() }
})

test('line additions deduplicate imported and complex pure text with bounded hash lookups', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['跨路径纯文本'])
    const [otherGroup] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['其他库'])
    const groupId = Number(group.insertId)
    const repository = materialsRepositoryHarness(connection, [], { materialTitle: (_title, text) => text, materialValue: (text) => text, jsonText: JSON.stringify, mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    await repository.add_complex_items({ groupId, entries: [{ text: '复杂文本', images: [] }], autoDeduplicate: true }, {})
    const hash = (text) => createHash('sha256').update(JSON.stringify({ text, imageHashes: [] })).digest('hex')
    // 使用导入已有的纯文本记录形状，涵盖目标库、软删除和类型边界。
    await connection.query('INSERT INTO material_items (group_id, item_type, value, content_hash, deleted_at) VALUES ?', [[
      [groupId, 'text', '导入文本', hash('导入文本'), null],
      [Number(otherGroup.insertId), 'text', '其他库文本', hash('其他库文本'), null],
      [groupId, 'text', '已删除文本', hash('已删除文本'), '2026-01-01 00:00:00'],
      [groupId, 'mixed', '混合文本', hash('混合文本'), null],
    ]])
    const counts = []
    const query = connection.query.bind(connection)
    connection.query = async (sql, params) => {
      if (sql.includes('SELECT value FROM material_items')) counts.push(params.length - 1)
      return query(sql, params)
    }
    const values = ['复杂文本', '导入文本', '其他库文本', '已删除文本', '混合文本', ...Array.from({ length: 1000 }, (_, index) => `新文本-${index}`)]
    const saved = await repository.add_items({ groupId, rawText: values.join('\n'), autoDeduplicate: true }, {})
    assert.deepEqual(saved.insertedValues, values.slice(2))
    assert.equal(saved.insertedIds.length, 1003)
    assert.ok(counts.length >= 3)
    assert.ok(counts.every((count) => count <= 1000))
  } finally { await connection.end() }
})

test('line additions roll back items, sources, request ledger and receipt together', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['回执事务失败'])
    const groupId = Number(group.insertId)
    const execute = connection.execute.bind(connection)
    let failReceipt = true
    connection.execute = async (sql, params) => {
      if (failReceipt && sql.includes('INSERT INTO material_batch_receipts')) throw new Error('receipt unavailable')
      return execute(sql, params)
    }
    const repository = materialsRepositoryHarness(connection, [])
    const payload = { groupId, rawText: 'I\nII', autoDeduplicate: false, requestId: 'line-transaction-123' }
    await assert.rejects(repository.add_items(payload, {}), /receipt unavailable/)
    for (const table of ['material_items', 'material_source_artifacts', 'mutation_requests', 'material_batch_receipts']) {
      const [[count]] = await connection.query(`SELECT COUNT(*) AS total FROM ${table}`)
      assert.equal(Number(count.total), 0, `${table} must roll back`)
    }
    failReceipt = false
    const saved = await repository.add_items(payload, {})
    assert.deepEqual(saved.insertedValues, ['I', 'II'])
    assert.deepEqual(await repository.add_items(payload, {}), saved)
  } finally { await connection.end() }
})

test('line additions derive inserted IDs from the MySQL session auto-increment step', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['自增步长'])
    const tagAssignments = []
    let stepQueries = 0
    // 数据库仍验证真实外键与来源归属；仅模拟 MySQL 多主写入时的自增间隔。
    const mysqlConnection = {
      driver: 'mysql',
      beginTransaction: connection.beginTransaction.bind(connection),
      commit: connection.commit.bind(connection),
      rollback: connection.rollback.bind(connection),
      execute: connection.execute.bind(connection),
      query: async (sql, params) => {
        if (sql === 'SELECT @@auto_increment_increment AS value') {
          stepQueries += 1
          return [[{ value: 3 }], []]
        }
        if (sql.startsWith('INSERT INTO material_items ')) {
          const rows = params[0].map((row, index) => [41 + index * 3, ...row])
          await connection.query(sql.replace('(group_id,', '(id, group_id,'), [rows])
          return [{ insertId: 41, affectedRows: rows.length }, []]
        }
        return connection.query(sql, params)
      },
    }
    const repository = materialsRepositoryHarness(mysqlConnection, tagAssignments)
    const saved = await repository.add_items({ groupId: Number(group.insertId), rawText: 'X\nY', autoDeduplicate: false, requestId: 'line-step-123' }, {})
    assert.deepEqual(saved.insertedIds, [41, 44])
    assert.deepEqual(tagAssignments.map((item) => item.itemId), [41, 44])
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, 41)), 'X')
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, 44)), 'Y')
    assert.equal(stepQueries, 1)
  } finally { await connection.end() }
})

test('complex additions use the MySQL session step for source ownership, outcomes and receipt replay', async () => {
  const connection = await openMigratedConnection()
  try {
    const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['复杂素材自增步长'])
    let stepQueries = 0
    // 用真实来源外键验证归属，仅模拟 MySQL 多主写入的非连续自增 ID。
    const mysqlConnection = {
      driver: 'mysql',
      beginTransaction: connection.beginTransaction.bind(connection),
      commit: connection.commit.bind(connection),
      rollback: connection.rollback.bind(connection),
      execute: connection.execute.bind(connection),
      query: async (sql, params) => {
        if (sql === 'SELECT @@auto_increment_increment AS value') {
          stepQueries += 1
          return [[{ value: 3 }], []]
        }
        if (/^\s*INSERT INTO material_items\s/.test(sql)) {
          const rows = params[0].map((row, index) => [41 + index * 3, ...row])
          await connection.query(sql.replace('(group_id,', '(id, group_id,'), [rows])
          return [{ insertId: 41, affectedRows: rows.length }, []]
        }
        return connection.query(sql, params)
      },
    }
    const repository = materialsRepositoryHarness(mysqlConnection, [], { materialTitle: (_title, text) => text, materialValue: (text) => text, jsonText: JSON.stringify, mergedTagsJson: () => '[]', syncMaterialGroupTags: async () => undefined })
    const payload = { groupId: Number(group.insertId), autoDeduplicate: false, requestId: 'complex-step-123', entries: [{ clientId: 'one', text: 'A', images: [] }, { clientId: 'two', text: 'B', images: [] }] }
    const saved = await repository.add_complex_items(payload, {})
    assert.deepEqual(saved.insertedIds, [41, 44])
    assert.deepEqual(saved.outcomes.map((outcome) => ({ clientId: outcome.clientId, status: outcome.status, itemId: outcome.itemId })), [
      { clientId: 'one', status: 'saved', itemId: 41 },
      { clientId: 'two', status: 'saved', itemId: 44 },
    ])
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, 41)), 'A')
    assert.equal(sourceArtifactCanonicalText(await loadLatestMaterialSourceArtifact(connection, 44)), 'B')
    await connection.execute('UPDATE material_items SET value = ? WHERE id = ?', ['后续编辑', 44])
    assert.deepEqual(await repository.add_complex_items(payload, {}), saved)
    assert.equal(stepQueries, 1)
    const [[count]] = await connection.query('SELECT COUNT(*) AS total FROM material_items')
    assert.equal(Number(count.total), 2)
  } finally { await connection.end() }
})
