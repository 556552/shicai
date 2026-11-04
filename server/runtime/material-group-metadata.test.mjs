import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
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