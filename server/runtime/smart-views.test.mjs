import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqliteConnection } from '../db/sqlite.mjs'
import { createSmartViewsRepository } from '../domain/smartviews.repository.mjs'
import { SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/smartViewCommandSchemas.mjs'
import { loadSmartViewItems, normalizeSmartViewRule, previewSmartView, smartViewWhereClause } from './smart-views.mjs'

test('normalizes reusable smart view rules without hard-coded project scope', () => {
  assert.deepEqual(normalizeSmartViewRule({
    match: 'all',
    groupIds: [3, '3', 9, -1],
    conditions: [
      { field: 'weight', operator: 'gt', value: '5' },
      { field: 'tags', operator: 'contains_all', value: ['重点', '#待办', '重点'] },
      { field: 'favorite', operator: 'gt', value: false },
    ],
  }), {
    version: 1,
    match: 'all',
    groupIds: [3, 9],
    conditions: [
      { field: 'weight', operator: 'gt', value: 5 },
      { field: 'tags', operator: 'contains_all', value: ['重点', '待办'] },
      { field: 'favorite', operator: 'is', value: false },
    ],
  })
})

test('rejects incompatible operators and empty condition values at the command boundary', () => {
  assert.throws(
    () => SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS.save_smart_view({
      name: '无效规则',
      rule: { conditions: [{ field: 'favorite', operator: 'gt', value: true }] },
    }),
    /操作符 不支持/,
  )
  assert.throws(
    () => SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS.save_smart_view({
      name: '空来源',
      rule: { conditions: [{ field: 'source', operator: 'contains', value: '' }] },
    }),
    /不能为空/,
  )
  assert.throws(
    () => SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS.save_smart_view({
      name: '无效阅读状态',
      rule: { conditions: [{ field: 'reading_status', operator: 'is', value: 'paused' }] },
    }),
    /阅读状态/,
  )
})

test('builds one parameterized query for activity, tags, OCR and review state', () => {
  const where = smartViewWhereClause({
    match: 'all',
    groupIds: [2],
    conditions: [
      { field: 'last_used_at', operator: 'unused_days', value: 30 },
      { field: 'tags', operator: 'contains_any', value: ['灵感'] },
      { field: 'ocr_review', operator: 'is', value: true },
      { field: 'favorite', operator: 'is', value: true },
      { field: 'reviewed', operator: 'is', value: false },
    ],
  })
  assert.match(where.sql, /i\.group_id IN/)
  assert.match(where.sql, /rs\.last_hit_at/)
  assert.match(where.sql, /item_tags/)
  assert.match(where.sql, /needsreview/)
  assert.match(where.sql, /i\.favorite = 1/)
  assert.match(where.sql, /NOT EXISTS[\s\S]+memory_plans/)
  assert.deepEqual(where.params, [2, 30, 30, '灵感', 'ocr待校对'])
  assert.doesNotMatch(where.sql, /灵感/)
})

test('supports any-match collections while keeping active material guards mandatory', () => {
  const where = smartViewWhereClause({
    match: 'any',
    conditions: [
      { field: 'created_at', operator: 'within_days', value: 7 },
      { field: 'miss_rounds', operator: 'gte', value: 10 },
    ],
  })
  assert.match(where.sql, /i\.deleted_at IS NULL AND i\.enabled = 1/)
  assert.match(where.sql, /\) OR \(/)
  assert.deepEqual(where.params, [7, 10])
})

test('executes the same dynamic collection query on SQLite with live activity data', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'smart-views-'))
  const conn = await createSqliteConnection({ path: path.join(directory, 'test.sqlite3') })
  try {
    await conn.query('CREATE TABLE material_groups (id INTEGER PRIMARY KEY, name TEXT, archived INTEGER, deleted_at TEXT, parent_group_id INTEGER, content_mode TEXT DEFAULT \'direct\')')
    await conn.query(`CREATE TABLE material_items (
      id INTEGER PRIMARY KEY, revision INTEGER, group_id INTEGER, item_type TEXT, title TEXT, value TEXT,
      tags_json TEXT, enabled INTEGER, weight REAL, content_hash TEXT, note TEXT, favorite INTEGER,
      pinned INTEGER, source_meta_json TEXT, custom_fields_json TEXT, import_session_id INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT
    )`)
    await conn.query('CREATE TABLE random_item_stats (item_id INTEGER PRIMARY KEY, hit_count INTEGER, miss_rounds INTEGER, last_hit_round INTEGER, last_hit_at TEXT, last_hit_history_id INTEGER)')
    await conn.query('CREATE TABLE random_group_stats (group_id INTEGER PRIMARY KEY, current_round INTEGER)')
    await conn.query('CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT)')
    await conn.query('CREATE TABLE item_tags (target_type TEXT, item_id INTEGER, tag_id INTEGER)')
    await conn.query('CREATE TABLE memory_cards (id INTEGER PRIMARY KEY, source_item_id INTEGER)')
    await conn.query('CREATE TABLE memory_plans (history_id INTEGER, card_id INTEGER, enabled INTEGER, review_count INTEGER)')
    await conn.query('CREATE TABLE material_assets (id INTEGER PRIMARY KEY, item_id INTEGER)')
    await conn.query('CREATE TABLE material_reading_states (item_id INTEGER PRIMARY KEY, status TEXT)')
    await conn.query(`CREATE TABLE smart_views (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(120) NOT NULL,
      description VARCHAR(500) NULL,
      rule_json LONGTEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_smart_views_name (name),
      KEY idx_smart_views_updated (updated_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
    await conn.query('INSERT INTO material_groups (id, name, archived, deleted_at) VALUES (1, ?, 0, NULL)', ['素材库'])
    await conn.query('INSERT INTO random_group_stats (group_id, current_round) VALUES (1, 12)')
    await conn.query(`INSERT INTO material_items
      (id, revision, group_id, item_type, title, value, tags_json, enabled, weight, favorite, pinned, source_meta_json, created_at, updated_at, deleted_at)
      VALUES
      (1, 1, 1, 'text', '旧素材', '超过三十天未使用', '[]', 1, 6, 0, 0, NULL, '2026-05-01 00:00:00', CURRENT_TIMESTAMP, NULL),
      (2, 1, 1, 'text', '新素材', '最近加入', '[]', 1, 8, 0, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)`)
    await conn.query(`INSERT INTO random_item_stats
      (item_id, hit_count, miss_rounds, last_hit_round, last_hit_at, last_hit_history_id)
      VALUES (1, 2, 12, 0, '2026-05-20 00:00:00', 10)`)
    await conn.query("INSERT INTO material_reading_states (item_id, status) VALUES (1, 'read')")
    const readingResult = await previewSmartView(conn, {
      match: 'all',
      conditions: [{ field: 'reading_status', operator: 'is', value: 'read' }],
    })
    assert.equal(readingResult.total, 1)
    assert.equal(readingResult.samples[0]?.title, '旧素材')
    const result = await previewSmartView(conn, {
      match: 'all',
      conditions: [
        { field: 'last_used_at', operator: 'unused_days', value: 30 },
        { field: 'weight', operator: 'gt', value: 5 },
      ],
    })
    assert.equal(result.total, 1)
    assert.equal(result.samples[0]?.title, '旧素材')
    const repository = createSmartViewsRepository({ withConfiguredConn: (handler) => handler(conn) })
    const saved = await repository.save_smart_view({
      id: null,
      name: '长期未使用的高权重素材',
      description: '集成测试',
      rule: {
        match: 'all',
        conditions: [
          { field: 'last_used_at', operator: 'unused_days', value: 30 },
          { field: 'weight', operator: 'gt', value: 5 },
        ],
      },
    })
    assert.equal(saved.itemCount, 1)
    assert.equal((await repository.list_smart_views())[0]?.name, saved.name)
    assert.equal((await repository.load_smart_view_items({ id: saved.id, limit: 20 }))[0]?.id, 1)
    assert.equal((await repository.delete_smart_view({ id: saved.id })).deletedCount, 1)
    await conn.query(`INSERT INTO material_items
      (id, revision, group_id, item_type, title, value, tags_json, enabled, weight, favorite, pinned, source_meta_json, created_at, updated_at, deleted_at)
      VALUES
      (3, 1, 1, 'text', '素材 3', '3', '[]', 1, 1, 0, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL),
      (4, 1, 1, 'text', '素材 4', '4', '[]', 1, 1, 0, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL),
      (5, 1, 1, 'text', '素材 5', '5', '[]', 1, 1, 0, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL),
      (6, 1, 1, 'text', '素材 6', '6', '[]', 1, 1, 0, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL),
      (7, 1, 1, 'text', '素材 7', '7', '[]', 1, 1, 0, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL),
      (8, 1, 1, 'text', '素材 8', '8', '[]', 1, 1, 0, 0, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)`)
    const sampled = await loadSmartViewItems(conn, { conditions: [] }, { limit: 3, randomCandidate: true })
    assert.deepEqual(sampled.map((item) => item.id), [1, 2, 3, 4, 5, 6, 7, 8])
  } finally {
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})