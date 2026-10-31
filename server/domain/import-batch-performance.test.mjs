import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
const dataRoot = await mkdtemp(path.join(tmpdir(), 'shicai-import-prepared-data-'))
process.env.APP_DATA_DIR = dataRoot
const { createImportsRepository } = await import('./imports.repository.mjs')
const { createServerCommandContext } = await import('../runtime/core.mjs')
const { prepareImportAssetBatch } = await import('../runtime/import-prepared-assets.mjs')
const { resolveMaterialAssetPath } = await import('../media/assets.mjs')
const { SCHEMA_MIGRATIONS } = await import('../runtime/schema.mjs')
test.after(async () => { await rm(dataRoot, { recursive: true, force: true }) })

test('import batches saved and duplicate statuses while retaining source revisions', async () => {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('batch-test')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('batch-test', 1, 'running', 'worker', 8)")
    for (let index = 0; index < 8; index++) {
      await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, text_content, status, sort_order) VALUES (1, ?, 1, 'text', ?, 'uploaded', ?)", [`item-${index}`, `text-${index % 6}`, index])
    }
    const statusUpdates = []
    let artifactInserts = 0
    const conn = {
      driver: db.driver,
      query: (sql, params) => { if (/INSERT INTO material_source_artifacts/.test(sql)) artifactInserts++; return db.query(sql, params) },
      execute: async (sql, params) => {
        // MySQL 8 不支持保存点的 prepared statement 协议，控制语句必须走 query。
        assert.doesNotMatch(sql, /^(SAVEPOINT|RELEASE SAVEPOINT|ROLLBACK TO SAVEPOINT)\b/)
        if (/UPDATE import_items SET status = '(saved|skipped)'/.test(sql)) statusUpdates.push(sql)
        return db.execute(sql, params)
      },
      beginTransaction: db.beginTransaction.bind(db), commit: db.commit.bind(db), rollback: db.rollback.bind(db),
    }
    const repository = createImportsRepository({ ...createServerCommandContext(), withConfiguredConn: (handler) => handler(conn), withConfiguredReadConn: (handler) => handler(conn), actorLabel: () => 'test', removeImportSessionStaging: async () => {} })
    const result = await repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: Array.from({ length: 8 }, (_, index) => `item-${index}`) }, {})
    assert.equal(result.savedItems.length, 6)
    assert.equal(result.skippedItems.length, 2)
    assert.equal(statusUpdates.length, 2)
    const [items] = await db.query('SELECT status, material_item_id, target_group_id FROM import_items ORDER BY id')
    assert.ok(items.slice(0, 6).every((item) => item.status === 'saved' && item.material_item_id && item.target_group_id === 1))
    assert.ok(items.slice(6).every((item) => item.status === 'skipped' && item.material_item_id === null))
    const [artifacts] = await db.query('SELECT revision FROM material_source_artifacts')
    assert.equal(artifacts.length, 6)
    assert.equal(artifactInserts, 1)
    assert.ok(artifacts.every((artifact) => artifact.revision === 1))
  } finally { await db.end() }
})


test('a failed artifact batch replays item validation and deduplication without losing partial success', async () => {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('artifact-failure')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('artifact-failure', 1, 'running', 'worker', 3)")
    for (const [index, text] of ['bad', 'good', 'bad'].entries()) {
      await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, text_content, status, sort_order) VALUES (1, ?, 1, 'text', ?, 'uploaded', ?)", [`item-${index}`, text, index])
    }
    let rejectedBatch = false
    const conn = {
      driver: db.driver, execute: db.execute.bind(db),
      beginTransaction: db.beginTransaction.bind(db), commit: db.commit.bind(db), rollback: db.rollback.bind(db),
      query: (sql, params) => {
        if (/INSERT INTO material_source_artifacts/.test(sql) && params[0].some((row) => JSON.parse(row.at(-1)).parts.some((part) => part.dataBase64 === Buffer.from('bad', 'utf16le').toString('base64')))) {
          if (params[0].length > 1) rejectedBatch = true
          const error = new Error('simulated artifact constraint'); error.code = 'ER_DATA_TOO_LONG'; throw error
        }
        return db.query(sql, params)
      },
    }
    const repository = createImportsRepository({ ...createServerCommandContext(), withConfiguredConn: (run) => run(conn), withConfiguredReadConn: (run) => run(conn), actorLabel: () => 'test', removeImportSessionStaging: async () => {} })
    const result = await repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: ['item-0', 'item-1', 'item-2'] }, {})
    assert.equal(rejectedBatch, true)
    assert.equal(result.savedItems.length, 1)
    assert.equal(result.failedItems.length, 2)
    assert.equal(result.skippedItems.length, 0)
    assert.deepEqual((await db.query('SELECT value FROM material_items'))[0].map((row) => row.value), ['good'])
    assert.equal((await db.query('SELECT revision FROM material_source_artifacts'))[0].length, 1)
    assert.deepEqual((await db.query('SELECT status FROM import_items ORDER BY sort_order'))[0].map((row) => row.status), ['failed', 'saved', 'failed'])
  } finally { await db.end() }
})


for (const state of ['unchanged', 'changed', 'lease-lost', 'unbounded']) {
  test(`prepared import retains file and worker validation: ${state}`, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-stage-'))
    const file = path.join(dir, 'image')
    const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    try {
      await writeFile(file, 'old-image')
      await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
      await db.execute("INSERT INTO material_groups (name) VALUES ('prepared-test')")
      await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('prepared-test', 1, 'running', 'worker', 1)")
      await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, 'item', 1, 'image', 'uploaded', 0)")
      await db.execute("INSERT INTO import_item_assets (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size, staging_file_path) VALUES (1, 1, 'item', 0, 'image.png', 'image/png', 9, 'image')")
      let readLease = false
      let writeLease = false
      let mutationDone = false
      let outsidePaths = 0
      const repository = createImportsRepository({
        ...createServerCommandContext(),
        withConfiguredReadConn: async (handler) => {
          readLease = true
          try { return await handler(db) } finally { readLease = false }
        },
        withConfiguredConn: async (handler) => {
          if (!mutationDone && outsidePaths && state === 'changed') { mutationDone = true; await writeFile(file, 'new-image') }
          if (!mutationDone && outsidePaths && state === 'lease-lost') { mutationDone = true; await db.execute("UPDATE import_sessions SET locked_by = 'other' WHERE id = 1") }
          writeLease = true
          try { return await handler(db) } finally { writeLease = false }
        },
        resolveImportStagingPath: () => { if (!readLease && !writeLease) outsidePaths++; return file },
        actorLabel: () => 'test', removeImportStagingFiles: async () => {},
      })
      const action = () => repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: state === 'unbounded' ? [] : ['item'] }, {})
      if (state === 'lease-lost') {
        await assert.rejects(action(), { code: 'IMPORT_QUEUE_LEASE_LOST' })
        assert.equal((await db.query('SELECT id FROM material_items'))[0].length, 0)
      } else {
        const result = await action()
        assert.equal(result.savedItems.length, 1)
        const [[asset]] = await db.query('SELECT file_path FROM material_assets')
        assert.equal(await readFile(resolveMaterialAssetPath(asset.file_path), 'utf8'), state === 'changed' ? 'new-image' : 'old-image')
      }
      assert.ok(outsidePaths > 0, '图片预写必须在数据库租约外')
    } finally { await db.end(); await rm(dir, { recursive: true, force: true }) }
  })
}

test('slow image preparation does not hold the SQLite write lease', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-slow-'))
  const file = path.join(dir, 'image')
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  let resume
  const gate = new Promise((resolve) => { resume = resolve })
  let announce
  const started = new Promise((resolve) => { announce = resolve })
  try {
    await writeFile(file, 'old-image')
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('slow-test')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('slow-test', 1, 'running', 'worker', 1)")
    await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, 'item', 1, 'image', 'uploaded', 0)")
    await db.execute("INSERT INTO import_item_assets (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size, staging_file_path) VALUES (1, 1, 'item', 0, 'image.png', 'image/png', 9, 'image')")
    let writeTail = Promise.resolve()
    const withWrite = async (handler) => {
      const prior = writeTail
      let unlock
      writeTail = new Promise((resolve) => { unlock = resolve })
      await prior
      try { return await handler(db) } finally { unlock() }
    }
    const repository = createImportsRepository({ ...createServerCommandContext(),
      withConfiguredReadConn: (handler) => handler(db), withConfiguredConn: withWrite,
      resolveImportStagingPath: () => file, removeImportStagingFiles: async () => {}, actorLabel: () => 'test',
    }, { prepareBatch: async (...args) => { announce(); await gate; return prepareImportAssetBatch(...args) } })
    const pending = repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: ['item'] }, {})
    await started
    let timer
    const saved = await Promise.race([
      withWrite(async (conn) => { await conn.execute("INSERT INTO material_groups (name) VALUES ('parallel-save')"); return true }),
      new Promise((resolve) => { timer = setTimeout(() => resolve(false), 200) }),
    ])
    clearTimeout(timer)
    assert.equal(saved, true, '预写卡住时普通保存不应等待')
    resume()
    assert.equal((await pending).savedItems.length, 1)
  } finally { resume(); await db.end(); await rm(dir, { recursive: true, force: true }) }
})
test('lost commit response preserves the prepared image and recovery marker', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-commit-'))
  const file = path.join(dir, 'image')
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await writeFile(file, 'image-bytes')
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('commit-test')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('commit-test', 1, 'running', 'worker', 1)")
    await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, 'item', 1, 'image', 'uploaded', 0)")
    await db.execute("INSERT INTO import_item_assets (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size, staging_file_path) VALUES (1, 1, 'item', 0, 'image.png', 'image/png', 11, 'image')")
    let commits = 0
    const conn = {
      driver: db.driver, query: db.query.bind(db), execute: db.execute.bind(db),
      beginTransaction: db.beginTransaction.bind(db), rollback: db.rollback.bind(db),
      commit: async () => { await db.commit(); if (++commits === 2) throw new Error('commit response lost') },
    }
    const repository = createImportsRepository({ ...createServerCommandContext(),
      withConfiguredReadConn: (handler) => handler(db), withConfiguredConn: (handler) => handler(conn),
      resolveImportStagingPath: () => file, removeImportStagingFiles: async () => {}, actorLabel: () => 'test',
    })
    await assert.rejects(repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: ['item'] }, {}), /commit response lost/)
    const [[asset]] = await db.query('SELECT file_path FROM material_assets')
    assert.equal(await readFile(resolveMaterialAssetPath(asset.file_path), 'utf8'), 'image-bytes')
    const [[audit]] = await db.query("SELECT action, payload_json FROM import_audit_logs WHERE action LIKE 'ic:%'")
    const jobId = audit.action.slice(3)
    assert.ok(JSON.parse(audit.payload_json).retainedPaths.includes(asset.file_path))
    await readFile(path.join(dataRoot, 'uploads', 'import-prepared-journal', '1', jobId))
  } finally { await db.end(); await rm(dir, { recursive: true, force: true }) }
})

test('missing thumbnail fails only its item without publishing an image', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-thumb-'))
  const file = path.join(dir, 'image')
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await writeFile(file, 'image-bytes')
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('thumb-test')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('thumb-test', 1, 'running', 'worker', 1)")
    await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, 'item', 1, 'image', 'uploaded', 0)")
    await db.execute("INSERT INTO import_item_assets (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size, staging_file_path, thumbnail_staging_file_path, thumbnail_mime_type) VALUES (1, 1, 'item', 0, 'image.png', 'image/png', 11, 'image', 'missing', 'image/png')")
    const repository = createImportsRepository({ ...createServerCommandContext(), withConfiguredReadConn: (handler) => handler(db),
      withConfiguredConn: (handler) => handler(db), resolveImportStagingPath: (name) => path.join(dir, name),
      removeImportStagingFiles: async () => {}, actorLabel: () => 'test' })
    const result = await repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: ['item'] }, {})
    assert.equal(result.failedItems.length, 1)
    assert.equal((await db.query('SELECT id FROM material_items'))[0].length, 0)
    assert.equal((await db.query('SELECT id FROM material_assets'))[0].length, 0)
  } finally { await db.end(); await rm(dir, { recursive: true, force: true }) }
})
test('a slow final metadata identity check can still delay the SQLite write lease', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-stat-'))
  const file = path.join(dir, 'image')
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  let resume
  const gate = new Promise((resolve) => { resume = resolve })
  let announce
  const started = new Promise((resolve) => { announce = resolve })
  try {
    await writeFile(file, 'image-bytes')
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('stat-test')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('stat-test', 1, 'running', 'worker', 1)")
    await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, 'item', 1, 'image', 'uploaded', 0)")
    await db.execute("INSERT INTO import_item_assets (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size, staging_file_path) VALUES (1, 1, 'item', 0, 'image.png', 'image/png', 11, 'image')")
    const { stat } = await import('node:fs/promises')
    let writeTail = Promise.resolve()
    const withWrite = async (handler) => {
      const prior = writeTail
      let unlock
      writeTail = new Promise((resolve) => { unlock = resolve })
      await prior
      try { return await handler(db) } finally { unlock() }
    }
    const repository = createImportsRepository({ ...createServerCommandContext(),
      withConfiguredReadConn: (handler) => handler(db), withConfiguredConn: withWrite,
      resolveImportStagingPath: () => file, removeImportStagingFiles: async () => {}, actorLabel: () => 'test',
      stat: async (target) => { announce(); await gate; return stat(target) },
    })
    const pending = repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: ['item'] }, {})
    await started
    let timer
    const waiting = withWrite(async (conn) => { await conn.execute("INSERT INTO material_groups (name) VALUES ('parallel-save')"); return true })
    const completed = await Promise.race([waiting, new Promise((resolve) => { timer = setTimeout(() => resolve(false), 80) })])
    clearTimeout(timer)
    assert.equal(completed, false, '身份核验仍持有写租约；不要将其误报为完全无等待')
    resume()
    assert.equal(await waiting, true)
    assert.equal((await pending).savedItems.length, 1)
  } finally { resume(); await db.end(); await rm(dir, { recursive: true, force: true }) }
})
test('verified content-addressed images and thumbnails need no filesystem access during the write lease', async () => {
  const { createHash } = await import('node:crypto')
  const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-hashed-'))
  const image = Buffer.from('original-image')
  const thumbnail = Buffer.from('thumb-image')
  const digest = (value) => createHash('sha256').update(value).digest('hex')
  const thumbnailName = `item-0-${digest(thumbnail).slice(0, 24)}-thumb.png`
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await writeFile(path.join(dir, 'image'), image)
    await writeFile(path.join(dir, thumbnailName), thumbnail)
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('hashed-test')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('hashed-test', 1, 'running', 'worker', 1)")
    await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, 'item', 1, 'image', 'uploaded', 0)")
    await db.execute("INSERT INTO import_item_assets (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size, content_hash, staging_file_path, thumbnail_staging_file_path, thumbnail_mime_type, thumbnail_size) VALUES (1, 1, 'item', 0, 'image.png', 'image/png', ?, ?, 'image', ?, 'image/png', ?)", [image.length, digest(image), thumbnailName, thumbnail.length])
    let statCalls = 0
    const repository = createImportsRepository({ ...createServerCommandContext(), withConfiguredReadConn: (handler) => handler(db),
      withConfiguredConn: (handler) => handler(db), resolveImportStagingPath: (name) => path.join(dir, name),
      stat: async () => { statCalls++; throw new Error('unexpected stat') },
      removeImportStagingFiles: async () => {}, actorLabel: () => 'test' })
    const result = await repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: ['item'] }, {})
    assert.equal(result.savedItems.length, 1)
    assert.equal(statCalls, 0)
    const [[asset]] = await db.query('SELECT file_path, thumbnail_path FROM material_assets')
    assert.deepEqual(await readFile(resolveMaterialAssetPath(asset.file_path)), image)
    assert.deepEqual(await readFile(resolveMaterialAssetPath(asset.thumbnail_path)), thumbnail)
  } finally { await db.end(); await rm(dir, { recursive: true, force: true }) }
})