import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createImportsRepository, prefetchImportAssets } from './imports.repository.mjs'
import { createServerCommandContext } from '../runtime/core.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'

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
    const conn = {
      driver: db.driver,
      query: db.query.bind(db),
      execute: async (sql, params) => {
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
    assert.ok(artifacts.every((artifact) => artifact.revision === 1))
  } finally { await db.end() }
})


test('prefetch stays within the byte budget, leaving larger files for the original path', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-prefetch-'))
  try {
    await writeFile(path.join(dir, 'one'), '1234')
    await writeFile(path.join(dir, 'thumb'), '12')
    await writeFile(path.join(dir, 'two'), '1234')
    const asset = (id, file, thumbnail = '') => ({ id, fileName: file, mimeType: 'image/png', stagingFilePath: file, thumbnailStagingFilePath: thumbnail, thumbnailMimeType: 'image/png' })
    const assets = new Map([['item', [asset(1, 'one', 'thumb'), asset(2, 'two')]]])
    const cached = await prefetchImportAssets(assets, { maxBytes: 6, resolvePath: (name) => path.join(dir, name), sha256: () => 'hash' })
    assert.equal(cached.size, 1)
    const [{ image }] = cached.values()
    assert.equal(image.buffer.toString(), '1234')
    assert.equal(image.thumbnail.buffer.toString(), '12')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

for (const state of ['unchanged', 'changed', 'lease-lost', 'over-budget', 'unbounded']) {
  test(`import prefetch preserves file and worker validation: ${state}`, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'shicai-import-stage-'))
    const file = path.join(dir, 'image')
    const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    try {
      await writeFile(file, 'old-image')
      await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
      await db.execute("INSERT INTO material_groups (name) VALUES ('prefetch-test')")
      await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('prefetch-test', 1, 'running', 'worker', 1)")
      await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status, sort_order) VALUES (1, 'item', 1, 'image', 'uploaded', 0)")
      await db.execute("INSERT INTO import_item_assets (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size, staging_file_path) VALUES (1, 1, 'item', 0, 'image.png', 'image/png', 9, 'image')")
      let readLease = false
      let writeLease = false
      let readLeases = 0
      let fallbackReads = 0
      let received
      let pathCallsOutsideLease = 0
      const repository = createImportsRepository({
        ...createServerCommandContext(),
        withConfiguredReadConn: async (handler) => {
          readLease = true
          readLeases++
          try { return await handler(db) } finally { readLease = false }
        },
        withConfiguredConn: async (handler) => {
          if (state === 'changed') await writeFile(file, 'new-image')
          if (state === 'lease-lost') await db.execute("UPDATE import_sessions SET locked_by = 'other' WHERE id = 1")
          writeLease = true
          try { return await handler(db) } finally { writeLease = false }
        },
        resolveImportStagingPath: () => { if (!readLease && !writeLease) pathCallsOutsideLease++; return file },
        stagedAssetToMaterialImage: async () => {
          fallbackReads++
          return { fileName: 'image.png', mimeType: 'image/png', buffer: await readFile(file), hash: 'x', thumbnail: null }
        },
        insertMaterialAssetsFromImageIterable: async (_conn, _id, images) => {
          for await (const image of images) received = image.buffer.toString()
          return { assets: [], writtenPaths: [] }
        },
        importPrefetchMaxBytes: state === 'over-budget' ? 4 : 1024,
        actorLabel: () => 'test', removeImportSessionStaging: async () => {},
      })
      const action = () => repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', clientItemIds: state === 'unbounded' ? [] : ['item'] }, {})
      if (state === 'lease-lost') {
        await assert.rejects(action(), { code: 'IMPORT_QUEUE_LEASE_LOST' })
        assert.equal((await db.query('SELECT id FROM material_items'))[0].length, 0)
      } else {
        const result = await action()
        assert.equal(result.savedItems.length, 1)
        assert.equal(received, state === 'changed' ? 'new-image' : 'old-image')
        assert.equal(fallbackReads, ['changed', 'over-budget', 'unbounded'].includes(state) ? 1 : 0)
      }
      assert.equal(readLeases, state === 'unbounded' ? 0 : 1)
      if (state !== 'unbounded') assert.ok(pathCallsOutsideLease > 0)
    } finally { await db.end(); await rm(dir, { recursive: true, force: true }) }
  })
}