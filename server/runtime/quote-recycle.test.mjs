import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createServerCommandContext } from './core.mjs'
import { undoOperation } from './operation-history.mjs'
import { restoreRecycleEntry } from './recycle-bin.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('restoring a deleted quote invalidates revisions held before deletion', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [group] = await connection.execute('INSERT INTO quote_groups (name) VALUES (?)', ['回收测试'])
    const [quote] = await connection.execute(
      `INSERT INTO quote_items (group_id, value, revision, deleted_at, deleted_by)
       VALUES (?, ?, 4, CURRENT_TIMESTAMP, ?)`,
      [Number(group.insertId), '待恢复语录', 'test'],
    )
    await connection.execute(
      'UPDATE quote_items SET tags_json = ? WHERE id = ?',
      [JSON.stringify(['恢复标签']), Number(quote.insertId)],
    )

    assert.equal(await restoreRecycleEntry(connection, 'quote_item', Number(quote.insertId)), 1)
    const [rows] = await connection.execute(
      'SELECT revision, deleted_at, deleted_by FROM quote_items WHERE id = ?',
      [Number(quote.insertId)],
    )
    assert.equal(Number(rows[0]?.revision), 5)
    assert.equal(rows[0]?.deleted_at, null)
    assert.equal(rows[0]?.deleted_by, null)
    const [tagRows] = await connection.query(
      `SELECT t.name FROM item_tags it
       INNER JOIN tags t ON t.id = it.tag_id
       WHERE it.target_type = 'quote' AND it.item_id = ?`,
      [Number(quote.insertId)],
    )
    assert.deepEqual(tagRows, [{ name: '恢复标签' }])
    assert.equal(await restoreRecycleEntry(connection, 'quote_item', Number(quote.insertId)), 0)
    const [unchangedRows] = await connection.execute('SELECT revision FROM quote_items WHERE id = ?', [Number(quote.insertId)])
    assert.equal(Number(unchangedRows[0]?.revision), 5)
  } finally {
    await connection.end()
  }
})

test('undoing quote deletion also increments the restored quote revision', async () => {
  const queries = []
  const syncedGroupIds = []
  const syncedItemIds = []
  const connection = {
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    execute: async (sql) => {
      if (sql.startsWith('SELECT * FROM operation_journal')) {
        return [[{
          id: 3,
          action: 'delete_quote',
          target_type: 'quote_item',
          reversible: 1,
          status: 'active',
          before_json: JSON.stringify({ itemIds: [19] }),
          after_json: '{}',
        }], []]
      }
      return [{ affectedRows: 1 }, []]
    },
    query: async (sql, params) => {
      queries.push({ sql, params })
      if (sql.includes('SELECT DISTINCT group_id')) return [[{ group_id: 7 }], []]
      return [{ affectedRows: 1 }, []]
    },
  }

  await undoOperation(connection, 3, 'test', undefined, {
    syncQuoteGroupTags: async (_conn, groupId) => { syncedGroupIds.push(groupId) },
    syncQuoteItemsTags: async (_conn, itemIds) => { syncedItemIds.push(...itemIds) },
  })

  const restore = queries.find((query) => query.sql.includes('UPDATE quote_items'))
  assert.match(restore?.sql ?? '', /revision = revision \+ 1/)
  assert.deepEqual(restore?.params, [19])
  assert.deepEqual(syncedGroupIds, [7])
  assert.deepEqual(syncedItemIds, [19])
})

test('server command context restores a deleted parent quote group before its quote and tags', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const context = createServerCommandContext()
    const [group] = await connection.execute('INSERT INTO quote_groups (name) VALUES (?)', ['父库恢复测试'])
    const groupId = Number(group.insertId)
    const [quote] = await connection.execute(
      'INSERT INTO quote_items (group_id, value, tags_json, revision) VALUES (?, ?, ?, 4)',
      [groupId, '随父库恢复的语录', JSON.stringify(['父库标签'])],
    )
    const quoteId = Number(quote.insertId)
    await context.writeOperationJournal(connection, {
      action: 'delete_quote',
      targetType: 'quote_item',
      actorLabel: 'test',
      summary: '删除语录',
      before: { itemIds: [quoteId] },
      after: { deletedAt: new Date().toISOString() },
    })
    const [operations] = await connection.execute(
      "SELECT id FROM operation_journal WHERE action = 'delete_quote' ORDER BY id DESC LIMIT 1",
    )
    await connection.execute(
      'UPDATE quote_items SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?',
      ['test', quoteId],
    )
    await connection.execute(
      'UPDATE quote_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?',
      ['test', groupId],
    )
    await connection.execute("DELETE FROM item_tags WHERE target_type = 'quote' AND item_id = ?", [quoteId])

    await context.undoOperation(connection, Number(operations[0].id), 'test', context.restoreBackupData, {
      syncQuoteGroupTags: context.syncQuoteGroupTags,
      syncQuoteItemsTags: context.syncQuoteItemsTags,
    })

    const [groupRows] = await connection.execute('SELECT deleted_at FROM quote_groups WHERE id = ?', [groupId])
    const [quoteRows] = await connection.execute(
      'SELECT deleted_at, revision FROM quote_items WHERE id = ?',
      [quoteId],
    )
    const [tagRows] = await connection.query(
      `SELECT t.name FROM item_tags it
       INNER JOIN tags t ON t.id = it.tag_id
       WHERE it.target_type = 'quote' AND it.item_id = ?`,
      [quoteId],
    )
    assert.equal(groupRows[0]?.deleted_at, null)
    assert.equal(quoteRows[0]?.deleted_at, null)
    assert.equal(Number(quoteRows[0]?.revision), 5)
    assert.deepEqual(tagRows, [{ name: '父库标签' }])
  } finally {
    await connection.end()
  }
})