import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('category sibling repair renames duplicates before adding the unique index', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await conn.query(`CREATE TABLE material_categories (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id INTEGER
    )`)
    await conn.execute('INSERT INTO material_categories (id, name, parent_id) VALUES (1, ?, NULL), (2, ?, NULL), (3, ?, 9)', ['甲', '甲', '甲'])
    const migration = SCHEMA_MIGRATIONS.find((item) => item.version === 90)
    await migration.up(conn)
    const [rows] = await conn.query('SELECT id, name FROM material_categories ORDER BY id')
    assert.deepEqual(rows.map((row) => row.name), ['甲', '甲 (2)', '甲'])
    await assert.rejects(conn.execute('INSERT INTO material_categories (id, name, parent_id) VALUES (4, ?, NULL)', ['甲']))
  } finally {
    await conn.end()
  }
})
