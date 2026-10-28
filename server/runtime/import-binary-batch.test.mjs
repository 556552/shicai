import assert from 'node:assert/strict'
import test from 'node:test'
import { BINARY_IMPORT_BATCH } from './import-binary.mjs'
import { parseImportBinaryBatch, stageImportBinaryBatch } from './import-binary-batch.mjs'

const item = (index) => ({ clientItemId: `item-${index}`, assetIndex: 0, fileName: `${index}.png`, mimeType: 'image/png', fileSize: 10, thumbnailSize: 0 })
const header = (items) => encodeURIComponent(JSON.stringify({ sessionId: 1, items }))

test('bounded batch metadata validates lengths, item identities and headers', () => {
  const parsed = parseImportBinaryBatch(header([item(1), item(2)]))
  assert.equal(parsed.totalBytes, 20)
  assert.equal(parsed.items[0].sessionId, 1)
  assert.throws(() => parseImportBinaryBatch(header([item(1), item(1)])), /重复/)
  assert.throws(() => parseImportBinaryBatch(header(Array.from({ length: 9 }, (_, i) => item(i)))), /无效/)
  assert.throws(() => parseImportBinaryBatch(header([{ ...item(1), fileSize: 20 * 1024 * 1024 }])), /无效/)
  assert.throws(() => parseImportBinaryBatch(header(Array.from({ length: 4 }, (_, i) => ({ ...item(i), fileSize: 9 * 1024 * 1024 })))), /容量上限/)
  assert.throws(() => parseImportBinaryBatch('x'.repeat(8193)), /无效/)
})

test('batch checks capacity once and reports completed items before first failure', async () => {
  const items = parseImportBinaryBatch(header([item(1), item(2), item(3)])).items
  let scans = 0
  const attempts = []
  const result = await stageImportBinaryBatch(items, {
    importStorageStatus: async (bytes) => { scans += 1; assert.equal(bytes, 30); return { ok: true } },
    stage: async (payload) => {
      attempts.push(payload.clientItemId)
      assert.equal(payload[BINARY_IMPORT_BATCH].skipCapacity, true)
      if (payload.clientItemId === 'item-2') throw new Error('写入失败')
      return {}
    },
  })
  assert.equal(scans, 1)
  assert.deepEqual(attempts, ['item-1', 'item-2'])
  assert.deepEqual(result.results.map(({ clientItemId, ok }) => [clientItemId, ok]), [['item-1', true], ['item-2', false]])
  assert.match(result.results[1].error, /写入失败/)
})

test('insufficient batch capacity falls back to individual checks for partial success', async () => {
  const items = parseImportBinaryBatch(header([item(1), item(2)])).items
  const checked = []
  const result = await stageImportBinaryBatch(items, {
    importStorageStatus: async () => ({ ok: false }),
    stage: async (payload) => {
      assert.equal(payload[BINARY_IMPORT_BATCH].skipCapacity, false)
      checked.push(payload.clientItemId)
      if (payload.clientItemId === 'item-2') throw new Error('配额不足')
      return {}
    },
  })
  assert.deepEqual(checked, ['item-1', 'item-2'])
  assert.deepEqual(result.results.map((entry) => entry.ok), [true, false])
})
// 使用真实 SQLite 命令路径核对批量预检与逐项提交、重试的衔接。
test('batch preflight writes and retries staged assets without per-item scans', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { mkdtemp, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { default: path } = await import('node:path')
  const { SqliteConnection } = await import('../db/sqlite.mjs')
  const { runSchemaMigrations } = await import('../db/migrations.mjs')
  const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
  const { createServerCommandContext } = await import('./core.mjs')
  const { createImportsRepository } = await import('../domain/imports.repository.mjs')
  const dir = await mkdtemp(path.join(tmpdir(), 'import-batch-'))
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('batch')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, total_count) VALUES ('batch-test', 1, 'preparing', 2)")
    for (let index = 1; index <= 2; index++) {
      await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, ?, 1, 'image', 'draft', ?)", [`item-${index}`, index])
      await writeFile(path.join(dir, `source-${index}`), '0123456789')
    }
    let checks = 0
    const capacity = async () => { checks += 1; return { ok: true } }
    const ctx = createServerCommandContext()
    const repository = createImportsRepository({ ...ctx,
      withConfiguredConn: (fn) => fn(db),
      withConfiguredReadConn: (fn) => fn(db),
      importStorageStatus: capacity,
      inspectImageFile: async (file, { fileName, mimeType }) => ({ sourcePath: file, fileName, mimeType, fileSize: 10, hash: fileName.repeat(12) }),
      resolveImportStagingPath: (relative) => path.join(dir, 'staged', relative),
      removeImportStagingFiles: async () => {},
    })
    const items = parseImportBinaryBatch(header([item(1), item(2)])).items.map((entry, index) => ({ ...entry, files: { filePath: path.join(dir, `source-${index + 1}`), thumbnailFilePath: '' } }))
    const stage = (payload) => repository.stage_import_item_asset(payload)
    for (let iteration = 0; iteration < 2; iteration++) {
      const result = await stageImportBinaryBatch(items, { importStorageStatus: capacity, stage })
      assert.deepEqual(result.results.map((entry) => entry.ok), [true, true])
    }
    assert.equal(checks, 2)
    const [rows] = await db.query('SELECT client_item_id, file_size FROM import_item_assets ORDER BY client_item_id')
    assert.deepEqual(rows.map((row) => [row.client_item_id, row.file_size]), [['item-1', 10], ['item-2', 10]])
  } finally {
    await db.end()
    await rm(dir, { recursive: true, force: true })
  }
})
test('cancelled batch does not begin further items after a successful commit', async () => {
  const items = parseImportBinaryBatch(header([item(1), item(2)])).items
  let cancelled = false
  const attempted = []
  const result = await stageImportBinaryBatch(items, {
    importStorageStatus: async () => ({ ok: true }),
    isCancelled: () => cancelled,
    stage: async (payload) => { attempted.push(payload.clientItemId); cancelled = true; return {} },
  })
  assert.deepEqual(attempted, ['item-1'])
  assert.deepEqual(result.results.map((entry) => entry.ok), [true])
})