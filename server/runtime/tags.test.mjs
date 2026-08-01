import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqliteConnection } from '../db/sqlite.mjs'
import { syncItemTagsBatch, syncMaterialGroupTags } from './tags.mjs'

test('synchronizes tag dictionaries and item links in bounded batches', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-tags-'))
  const conn = await createSqliteConnection({ path: path.join(directory, 'tags.sqlite3') })
  try {
    await conn.query('CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE)')
    await conn.query('CREATE TABLE item_tags (target_type TEXT NOT NULL, item_id INTEGER NOT NULL, tag_id INTEGER NOT NULL, PRIMARY KEY (target_type, item_id, tag_id))')
    await syncItemTagsBatch(conn, [
      { targetType: 'material', itemId: 1, tags: ['甲', '乙'] },
      { targetType: 'material', itemId: 2, tags: ['乙', '丙'] },
      { targetType: 'quote', itemId: 1, tags: ['甲'] },
    ])
    const [initialRows] = await conn.query(`
      SELECT it.target_type, it.item_id, t.name
      FROM item_tags it INNER JOIN tags t ON t.id = it.tag_id
      ORDER BY it.target_type, it.item_id, t.name
    `)
    assert.deepEqual(initialRows, [
      { target_type: 'material', item_id: 1, name: '乙' },
      { target_type: 'material', item_id: 1, name: '甲' },
      { target_type: 'material', item_id: 2, name: '丙' },
      { target_type: 'material', item_id: 2, name: '乙' },
      { target_type: 'quote', item_id: 1, name: '甲' },
    ])

    await syncItemTagsBatch(conn, [{ targetType: 'material', itemId: 1, tags: ['丁'] }])
    const [updatedRows] = await conn.query(`
      SELECT t.name FROM item_tags it INNER JOIN tags t ON t.id = it.tag_id
      WHERE it.target_type = 'material' AND it.item_id = 1 ORDER BY t.name
    `)
    assert.deepEqual(updatedRows, [{ name: '丁' }])
  } finally {
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})

test('group synchronization removes links left by soft-deleted items', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-tags-cleanup-'))
  const conn = await createSqliteConnection({ path: path.join(directory, 'tags.sqlite3') })
  try {
    await conn.query('CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE)')
    await conn.query('CREATE TABLE item_tags (target_type TEXT NOT NULL, item_id INTEGER NOT NULL, tag_id INTEGER NOT NULL, PRIMARY KEY (target_type, item_id, tag_id))')
    await conn.query('CREATE TABLE material_items (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL, title TEXT, value TEXT, tags_json TEXT, deleted_at TEXT)')
    await conn.query("INSERT INTO tags (id, name) VALUES (1, '旧标签')")
    await conn.query("INSERT INTO material_items (id, group_id, title, value, tags_json, deleted_at) VALUES (1, 7, '已删除', '内容', '[\"旧标签\"]', CURRENT_TIMESTAMP)")
    await conn.query("INSERT INTO item_tags (target_type, item_id, tag_id) VALUES ('material', 1, 1)")

    await syncMaterialGroupTags(conn, 7)

    const [links] = await conn.query('SELECT * FROM item_tags')
    assert.deepEqual(links, [])
  } finally {
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})
