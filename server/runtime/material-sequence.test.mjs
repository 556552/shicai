import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadMaterialPage } from './material-helpers.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

async function createLibrary() {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
  const [groupResult] = await connection.execute(
    'INSERT INTO material_groups (name) VALUES (?)',
    ['资料分析'],
  )
  return { connection, groupId: Number(groupResult.insertId) }
}

test('material page numbers follow input order and keeps numbers after search', async () => {
  const { connection, groupId } = await createLibrary()
  try {
    for (const value of ['最早', '中间', '最晚']) {
      await connection.execute(
        `INSERT INTO material_items (group_id, item_type, value, tags_json) VALUES (?, 'text', ?, '[]')`,
        [groupId, value],
      )
    }

    const page = await loadMaterialPage(connection, { groupId, sortMode: 'created_desc', limit: 20 })
    assert.deepEqual(page.items.map((item) => item.value), ['最晚', '中间', '最早'])
    assert.deepEqual(page.items.map((item) => item.sequenceNumber), [3, 2, 1])

    const searched = await loadMaterialPage(connection, {
      groupId,
      searchTerm: '最早',
      sortMode: 'created_desc',
      limit: 20,
    })
    assert.equal(searched.total, 1)
    assert.equal(searched.items[0]?.value, '最早')
    assert.equal(searched.items[0]?.sequenceNumber, 1)
  } finally {
    await connection.end()
  }
})

test('pinned and favorite items move to the front without changing sequence numbers', async () => {
  const { connection, groupId } = await createLibrary()
  try {
    for (const value of ['最早', '中间', '最晚']) {
      await connection.execute(
        `INSERT INTO material_items (group_id, item_type, value, tags_json) VALUES (?, 'text', ?, '[]')`,
        [groupId, value],
      )
    }
    const [rows] = await connection.query(
      'SELECT id, value FROM material_items WHERE group_id = ? ORDER BY id ASC',
      [groupId],
    )
    const first = rows.find((row) => row.value === '最早')
    const middle = rows.find((row) => row.value === '中间')
    await connection.execute('UPDATE material_items SET pinned = 1 WHERE id = ?', [first.id])
    await connection.execute('UPDATE material_items SET favorite = 1 WHERE id = ?', [middle.id])

    const page = await loadMaterialPage(connection, { groupId, sortMode: 'created_desc', limit: 20 })
    assert.deepEqual(page.items.map((item) => item.value), ['最早', '中间', '最晚'])
    assert.deepEqual(page.items.map((item) => item.sequenceNumber), [1, 2, 3])
  } finally {
    await connection.end()
  }
})
