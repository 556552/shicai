import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('SQLite FTS indexes rebuild existing rows and follow writes', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-fts-'))
  const conn = await createSqliteConnection({ path: path.join(directory, 'fts.sqlite3') })
  try {
    await conn.query('CREATE TABLE material_items (id INTEGER PRIMARY KEY, title TEXT, value TEXT, tags_json TEXT, note TEXT)')
    await conn.query('CREATE TABLE quote_items (id INTEGER PRIMARY KEY, value TEXT, tags_json TEXT)')
    await conn.query('CREATE TABLE generation_history (id INTEGER PRIMARY KEY, result_name TEXT, source_label TEXT, result TEXT, rule_snapshot TEXT)')
    await conn.query("INSERT INTO material_items (id, title, value, tags_json, note) VALUES (1, '旧标题', '可检索内容', '[]', '')")

    const migration = SCHEMA_MIGRATIONS.find((entry) => entry.name === 'sqlite_full_text_search')
    await migration.up(conn)
    const [rebuilt] = await conn.query("SELECT rowid FROM material_items_fts WHERE material_items_fts MATCH '可检索'")
    assert.deepEqual(rebuilt, [{ rowid: 1 }])

    await conn.query("UPDATE material_items SET value = '更新后的全文词语' WHERE id = 1")
    const [updated] = await conn.query("SELECT rowid FROM material_items_fts WHERE material_items_fts MATCH '全文词语'")
    assert.deepEqual(updated, [{ rowid: 1 }])
    await conn.query('DELETE FROM material_items WHERE id = 1')
    const [deleted] = await conn.query("SELECT rowid FROM material_items_fts WHERE material_items_fts MATCH '全文词语'")
    assert.deepEqual(deleted, [])
  } finally {
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})
