import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { loadRecycleBin, restoreRecycleEntry } from './recycle-bin.mjs'
import { VERSION_OPERATION_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/versionOperationCommandSchemas.mjs'

async function fixture(run) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['测试库'])
    const rows = Array.from({ length: 215 }, (_, index) => [group.insertId, index === 0 ? '旧记录 100%_完成' : `记录 ${index + 1}`, '2026-11-01 12:00:00', '测试用户'])
    await conn.query('INSERT INTO material_items (group_id, value, deleted_at, deleted_by) VALUES ?', [rows])
    await conn.execute("INSERT INTO quote_groups (name, deleted_at) VALUES ('语录库', '2026-11-01 12:00:00')")
    await run(conn)
  } finally { await conn.end() }
}

test('recycle pagination reaches all 215 items with tied timestamps, without duplicates after a restore', async () => {
  await fixture(async (conn) => {
    const first = await loadRecycleBin(conn, { paged: true, limit: 80 })
    assert.equal(first.items?.length, 80)
    assert.equal(first.hasMore, true)
    await restoreRecycleEntry(conn, 'material_item', first.items[0].targetId)
    const second = await loadRecycleBin(conn, { paged: true, limit: 80, cursor: first.nextCursor })
    const third = await loadRecycleBin(conn, { paged: true, limit: 80, cursor: second.nextCursor })
    assert.equal(third.hasMore, false)
    assert.equal(third.nextCursor, null)
    const entries = [...first.items, ...second.items, ...third.items]
    assert.equal(entries.length, 216)
    assert.equal(new Set(entries.map((entry) => `${entry.targetType}:${entry.targetId}`)).size, 216)
    assert.equal(entries.filter((entry) => entry.targetType === 'material_item').length, 215)
    assert.equal((await loadRecycleBin(conn, 200)).length, 200)
  })
})

test('recycle search and type filter apply before the page limit and treat SQL wildcards literally', async () => {
  await fixture(async (conn) => {
    const found = await loadRecycleBin(conn, { paged: true, limit: 10, searchTerm: '100%_', targetType: 'material_item' })
    assert.equal(found.items?.length, 1)
    assert.match(found.items[0].label, /旧记录/)
    assert.equal(found.hasMore, false)
    const chineseType = await loadRecycleBin(conn, { paged: true, searchTerm: '素材', limit: 1 })
    assert.equal(chineseType.items[0].targetType, 'material_item')
    assert.equal(chineseType.hasMore, true)
    const englishType = await loadRecycleBin(conn, { paged: true, searchTerm: 'quote_group' })
    assert.equal(englishType.items.length, 1)
    assert.equal(englishType.items[0].targetType, 'quote_group')
    const quotes = await loadRecycleBin(conn, { paged: true, targetType: 'quote_group' })
    assert.equal(quotes.items.length, 1)
    assert.equal(quotes.items[0].targetType, 'quote_group')
    await restoreRecycleEntry(conn, 'material_item', found.items[0].targetId)
    assert.equal((await loadRecycleBin(conn, { paged: true, searchTerm: '100%_' })).items.length, 0)
  })
})

test('recycle cursors reject mismatched filters and malformed values', async () => {
  await fixture(async (conn) => {
    const first = await loadRecycleBin(conn, { paged: true, limit: 2, targetType: 'material_item' })
    await assert.rejects(loadRecycleBin(conn, { paged: true, cursor: first.nextCursor, targetType: 'quote_group' }), /分页/)
    await assert.rejects(loadRecycleBin(conn, { paged: true, cursor: 'broken' }), /分页/)
  })
})

test('recycle page command validates filters and bounded request values', () => {
  const validate = VERSION_OPERATION_COMMAND_PAYLOAD_SCHEMAS.load_recycle_bin
  assert.throws(() => validate({ paged: true, targetType: 'unknown' }), /类型/)
  assert.throws(() => validate({ paged: true, cursor: 'x'.repeat(3000) }), /分页/)
  const value = validate({ paged: true, limit: 80, searchTerm: '  历史  ', targetType: 'history' })
  assert.equal(value.paged, true)
  assert.equal(value.searchTerm, '历史')
})