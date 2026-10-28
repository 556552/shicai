import assert from 'node:assert/strict'
import test from 'node:test'
import { createImportsRepository } from '../domain/imports.repository.mjs'

test('reading a staged import asset does not hold a database lease during disk I/O', async () => {
  let leaseActive = false
  const repository = createImportsRepository({
    loadImportSession: async () => ({ id: 1 }),
    readFile: async () => {
      assert.equal(leaseActive, false)
      return Buffer.from('asset')
    },
    resolveImportStagingPath: (filePath) => filePath,
    withConfiguredConn: async (handler) => {
      leaseActive = true
      try {
        return await handler({
          execute: async () => [[{
            file_name: 'asset.png',
            mime_type: 'image/png',
            file_size: 5,
            content_hash: 'asset-hash',
            staging_file_path: 'asset.png',
            asset_index: 0,
          }]],
        })
      } finally {
        leaseActive = false
      }
    },
  })
  const result = await repository.get_import_item_asset({ sessionId: 1, clientItemId: 'item-1' })
  assert.equal(result.assets[0].dataUrl, 'data:image/png;base64,YXNzZXQ=')
})

test('staging prepares bytes without a write lease and preserves uncertain commits and old references', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const { mkdtemp, readFile: readDisk, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { default: path } = await import('node:path')
  const { SqliteConnection } = await import('../db/sqlite.mjs')
  const { runSchemaMigrations } = await import('../db/migrations.mjs')
  const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
  const { createServerCommandContext } = await import('./core.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'import-stage-lease-'))
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.execute("INSERT INTO material_groups (name) VALUES ('stage')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status) VALUES ('stage-test', 1, 'preparing')")
    await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, status) VALUES (1, 'item', 1, 'image', 'draft')")
    const ctx = createServerCommandContext()
    let writeActive = false
    let unblock
    let started
    const entered = new Promise((resolve) => { started = resolve })
    const gate = new Promise((resolve) => { unblock = resolve })
    const client = { ...ctx,
      withConfiguredReadConn: (fn) => fn(db),
      withConfiguredConn: async (fn) => { writeActive = true; try { return await fn(db) } finally { writeActive = false } },
      importStorageStatus: async () => ({ ok: true }),
      decodeImageUpload: ({ dataBase64 }) => ({ buffer: Buffer.from(dataBase64), fileName: 'image.png', mimeType: 'image/png', hash: ctx.sha256(dataBase64) }),
      resolveImportStagingPath: (relative) => path.join(root, relative),
      writeImportStagingFile: async (target, data) => { assert.equal(writeActive, false); started(); await gate; await ctx.writeImportStagingFile(target, data) },
    }
    const repository = createImportsRepository(client)
    const pending = repository.stage_import_item_asset({ sessionId: 1, clientItemId: 'item', assetIndex: 0, dataBase64: 'first' })
    await entered
    assert.equal(writeActive, false)
    await db.execute("UPDATE material_groups SET name = 'saved while waiting' WHERE id = 1")
    unblock()
    const first = await pending
    const oldFile = path.join(root, first.stagingFilePath)
    assert.equal(await readDisk(oldFile, 'utf8'), 'first')
    const second = await repository.stage_import_item_asset({ sessionId: 1, clientItemId: 'item', assetIndex: 0, dataBase64: 'second' })
    assert.equal(await readDisk(oldFile, 'utf8'), 'first')
    assert.equal(await readDisk(path.join(root, second.stagingFilePath), 'utf8'), 'second')
    const [[item]] = await db.execute('SELECT staging_file_path FROM import_items WHERE id = 1')
    assert.equal(item.staging_file_path, first.stagingFilePath)
    // 不支持硬链接时回退到已有原子复制；再次写相同内容走 EEXIST 幂等路径。
    const fallback = createImportsRepository(client, { publishLink: async () => { throw Object.assign(new Error('unsupported'), { code: 'ENOTSUP' }) } })
    const third = await fallback.stage_import_item_asset({ sessionId: 1, clientItemId: 'item', assetIndex: 0, dataBase64: 'fallback' })
    assert.equal(await readDisk(path.join(root, third.stagingFilePath), 'utf8'), 'fallback')
    await fallback.stage_import_item_asset({ sessionId: 1, clientItemId: 'item', assetIndex: 0, dataBase64: 'fallback' })

    const commitLost = { ...client, withConfiguredConn: (fn) => fn({
      driver: db.driver, query: db.query.bind(db), execute: db.execute.bind(db),
      beginTransaction: db.beginTransaction.bind(db), rollback: db.rollback.bind(db),
      commit: async () => { await db.commit(); throw new Error('lost commit response') },
    }) }
    await assert.rejects(createImportsRepository(commitLost).stage_import_item_asset({ sessionId: 1, clientItemId: 'item', assetIndex: 0, dataBase64: 'third' }), /lost commit response/)
    const [[asset]] = await db.execute('SELECT staging_file_path FROM import_item_assets WHERE item_id = 1')
    assert.equal(await readDisk(path.join(root, asset.staging_file_path), 'utf8'), 'third')
  } finally { await db.end(); await rm(root, { recursive: true, force: true }) }
})

test('expired prewrites in active sessions are reclaimed without touching assets or links', async () => {
  const { link, mkdtemp, readFile: readDisk, rm, symlink, utimes, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { default: path } = await import('node:path')
  const { cleanupPendingImportStaging } = await import('./import-staging.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'import-pending-gc-'))
  const { DatabaseSync } = await import('node:sqlite')
  const { SqliteConnection } = await import('../db/sqlite.mjs')
  const raw = new DatabaseSync(':memory:')
  raw.exec(`CREATE TABLE import_sessions (id INTEGER PRIMARY KEY, session_key TEXT);
    CREATE TABLE import_items (id INTEGER PRIMARY KEY, staging_file_path TEXT);
    CREATE TABLE import_item_assets (id INTEGER PRIMARY KEY, staging_file_path TEXT, thumbnail_staging_file_path TEXT);
    INSERT INTO import_sessions VALUES (1, 'session');`)
  const db = new SqliteConnection(raw, ':memory:')
  try {
    const old = path.join(root, 'one.png.stage-pending-12345678-1234-1234-1234-123456789abc')
    const temporary = `${old}.tmp-123-456-abcd`
    const fresh = path.join(root, 'fresh.png.stage-pending-12345678-1234-1234-1234-123456789abc')
    const asset = path.join(root, 'published.png')
    const linked = path.join(root, 'link.png.stage-pending-12345678-1234-1234-1234-123456789abc')
    for (const file of [old, temporary, fresh, asset]) await writeFile(file, 'content')
    await symlink(asset, linked)
    const past = new Date(Date.now() - 10_000)
    await utimes(old, past, past)
    await utimes(temporary, past, past)
    const target = path.join(root, 'one.png')
    await link(old, target)
    const referencedPending = path.join(root, 'saved.png.stage-pending-12345678-1234-1234-1234-123456789abc')
    const referencedTarget = path.join(root, 'saved.png')
    await writeFile(referencedPending, 'saved')
    await utimes(referencedPending, past, past)
    await link(referencedPending, referencedTarget)
    await db.execute('INSERT INTO import_item_assets (staging_file_path) VALUES (?)', ['uploads/import-staging/session/saved.png'])
    await cleanupPendingImportStaging(root, Date.now() - 5000, 'session', (fn) => fn(db))
    assert.equal(await readDisk(referencedTarget, 'utf8'), 'saved')
    await assert.rejects(readDisk(referencedPending), { code: 'ENOENT' })
    await assert.rejects(readDisk(target), { code: 'ENOENT' })
    await assert.rejects(readDisk(old), { code: 'ENOENT' })
    await assert.rejects(readDisk(temporary), { code: 'ENOENT' })
    assert.equal(await readDisk(fresh, 'utf8'), 'content')
    assert.equal(await readDisk(linked, 'utf8'), 'content')
  } finally { await db.end(); await rm(root, { recursive: true, force: true }) }
})
