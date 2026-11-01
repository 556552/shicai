import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { loadItemsForGroups } from './material-helpers.mjs'
import { syncMaterialCustomFieldIndexInBatches } from './custom-field-index.mjs'

test('collections page in the existing order without skipping rows or including archived groups', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    await conn.query('INSERT INTO material_groups (id, name, archived) VALUES ?', [[[101, 'first', 0], [102, 'second', 0], [103, 'archived', 1]]])
    const values = Array.from({ length: 405 }, (_, index) => [101 + index % 3, 'text', `正文-${index}`, index % 4 ? 1 : 0])
    await conn.query('INSERT INTO material_items (group_id, item_type, value, enabled) VALUES ?', [values])
    const [[counts]] = await conn.query('SELECT COUNT(*) AS total FROM material_items WHERE group_id IN (101, 102)')
    const expected = (await conn.query('SELECT id FROM material_items WHERE group_id IN (101, 102) ORDER BY group_id ASC, id DESC'))[0].map((row) => row.id)
    let cursor = null
    const ids = [], bytes = []
    do {
      const page = await loadItemsForGroups(conn, [102, 101, 103], { includeDisabled: true, paged: true, cursor })
      assert.ok(page.items.length <= 200)
      ids.push(...page.items.map((item) => item.id)); bytes.push(page.bytes)
      cursor = page.nextCursor
    } while (cursor)
    assert.deepEqual(ids, expected)
    assert.equal(new Set(ids).size, Number(counts.total))
    assert.ok(bytes.every((value) => value > 0))
    assert.deepEqual((await loadItemsForGroups(conn, [102, 101, 103], { includeDisabled: true })).map((item) => item.id), expected)
    assert.ok((await loadItemsForGroups(conn, [101, 102, 103])).every((item) => item.enabled))
    const first = await loadItemsForGroups(conn, [101, 102], { includeDisabled: true, paged: true })
    await assert.rejects(loadItemsForGroups(conn, [101, 102], { paged: true, cursor: first.nextCursor }), /游标/)
    assert.equal((await loadItemsForGroups(conn, [], { paged: true })).nextCursor, null)
  } finally { await conn.end() }
})

test('collection hydration rejects content growth before reading enlarged bodies', async () => {
  let bodyReads = 0
  const conn = { query: async (sql) => {
    if (sql.includes(' AS row_bytes')) return [[{ id: 1, group_id: 1, row_bytes: 600 }]]
    bodyReads++
    assert.match(sql, /OCTET_LENGTH/)
    assert.match(sql, /<= CASE id WHEN \? THEN \?/)
    return [[]]
  } }
  await assert.rejects(loadItemsForGroups(conn, [1], { paged: true }), /已变化/)
  assert.equal(bodyReads, 1)
})

test('custom field hydration excludes bodies and releases leases between byte-bounded batches', async () => {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    const schema = JSON.stringify({ fields: [{ id: 'difficulty', name: 'difficulty', type: 'text' }] })
    await db.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = 1', [schema])
    const fields = JSON.stringify({ difficulty: 'x'.repeat(12_000) })
    await db.query('INSERT INTO material_items (group_id, item_type, value, custom_fields_json) VALUES ?', [Array.from({ length: 350 }, () => [1, 'text', '正文'.repeat(256), fields])])
    let leases = 0, active = false, checked = false
    const batches = [], insertBytes = []
    const conn = {
      driver: db.driver,
      execute: db.execute.bind(db), beginTransaction: db.beginTransaction.bind(db), commit: db.commit.bind(db), rollback: db.rollback.bind(db),
      query: async (sql, params) => {
        if (sql.startsWith('INSERT INTO material_custom_field_index\n')) {
          insertBytes.push(params[0].reduce((sum, row) => sum + 256 + row.reduce((bytes, value) => bytes + Buffer.byteLength(`${value ?? ''}`) * 2, 0), 0))
        }
        if (sql.startsWith('SELECT i.id')) {
          assert.doesNotMatch(sql, /i\.(value|title|source_meta_json)/)
          const result = await db.query(sql, params)
          batches.push(result[0].length)
          return result
        }
        return db.query(sql, params)
      },
    }
    const result = await syncMaterialCustomFieldIndexInBatches(async (run) => {
      leases++; active = true
      try { return await run(conn) } finally {
        active = false
        if (leases === 1) setImmediate(() => { assert.equal(active, false); checked = true })
      }
    }, 1)
    assert.equal(result, 350)
    assert.ok(leases >= 3)
    assert.ok(checked)
    assert.ok(batches.every((count) => count < 500))
    assert.ok(insertBytes.length > 1)
    assert.ok(insertBytes.every((bytes) => bytes <= 4 * 1024 * 1024))
    const [[state]] = await db.query('SELECT COUNT(*) AS count, SUM(OCTET_LENGTH(search_text)) AS bytes FROM material_custom_field_index_state')
    assert.equal(state.count, 350)
    assert.equal(state.bytes, 0)
    const [[entry]] = await db.query('SELECT COUNT(*) AS count, MAX(LENGTH(normalized_text)) AS size, MAX(LENGTH(normalized_value)) AS full_size FROM material_custom_field_index')
    assert.equal(entry.count, 350)
    assert.equal(entry.size, 1000)
    assert.equal(entry.full_size, 12_000)
  } finally { await db.end() }
})

test('random candidates preserve ascending IDs and reject byte overflow before hydration', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    await conn.query('INSERT INTO material_items (group_id, item_type, value, enabled) VALUES ?', [[ [1, 'text', 'a', 1], [1, 'text', 'b', 0], [1, 'text', 'c', 1] ]])
    const rows = await loadItemsForGroups(conn, [1], { randomCandidate: true })
    const expected = (await conn.query('SELECT id FROM material_items WHERE group_id = 1 AND enabled = 1 ORDER BY id ASC'))[0]
    assert.deepEqual(rows.map((row) => row.id), expected.map((row) => row.id))
  } finally { await conn.end() }
  let bodyReads = 0
  await assert.rejects(loadItemsForGroups({ query: async (sql) => {
    if (sql.includes(' AS row_bytes')) return [[{ id: 1, row_bytes: 1024 * 1024 * 1024 + 1 }]]
    bodyReads++; return [[]]
  } }, [1], { randomCandidate: true }), /字节预算/)
  assert.equal(bodyReads, 0)
})