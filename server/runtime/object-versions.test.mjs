import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import {
  loadObjectVersions,
  restoreObjectVersionSnapshot,
} from './object-versions.mjs'

test('returns field-level changes with actor and source device metadata', async () => {
  const conn = {
    query: async () => [[{
      id: 9,
      target_type: 'display_config',
      target_id: 3,
      target_key: '3',
      target_label: '默认素材库',
      action: 'save_group_display_config',
      operation_key: null,
      actor_label: 'browser:127.0.0.1',
      source_device: 'Safari · 客户端 device-1',
      before_json: JSON.stringify({ displayConfig: { defaultMode: 'auto', reader: { showOutline: false } } }),
      after_json: JSON.stringify({ displayConfig: { defaultMode: 'table', reader: { showOutline: true } } }),
      created_at: '2026-07-30 10:00:00',
    }]],
  }
  const [version] = await loadObjectVersions(conn, { targetType: 'display_config' })
  assert.equal(version.targetLabel, '默认素材库')
  assert.equal(version.actorLabel, 'browser:127.0.0.1')
  assert.equal(version.sourceDevice, 'Safari · 客户端 device-1')
  assert.deepEqual(version.changes.map((change) => change.path), [
    'displayConfig.defaultMode',
    'displayConfig.reader.showOutline',
  ])
})

test('restores a deleted configuration template from its whitelisted snapshot', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await conn.query(`CREATE TABLE config_templates (
      id INTEGER PRIMARY KEY,
      template_type TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      config_json TEXT NOT NULL,
      source_group_id INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`)
    const snapshot = {
      id: 12,
      templateType: 'display',
      name: '阅读展示',
      description: '适合长文本',
      config: { defaultMode: 'document' },
      sourceGroupId: null,
    }
    const restored = await restoreObjectVersionSnapshot(conn, {
      target_type: 'config_template',
      target_id: 12,
      target_key: '12',
    }, snapshot, {
      normalizeGroupDisplayConfig: (value) => value,
      normalizeTags: (value) => value,
      normalizedWeight: (value) => value,
      syncItemTags: async () => {},
    })
    assert.equal(restored.after.name, '阅读展示')
    assert.deepEqual(restored.after.config, { defaultMode: 'document' })
  } finally {
    await conn.end()
  }
})

test('restoring a quote version increments its optimistic revision', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await conn.query(`CREATE TABLE quote_groups (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL
    )`)
    await conn.query(`CREATE TABLE quote_items (
      id INTEGER PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 1,
      group_id INTEGER NOT NULL,
      value TEXT NOT NULL,
      tags_json TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      weight REAL NOT NULL DEFAULT 1,
      pinned INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT,
      deleted_by TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`)
    await conn.execute('INSERT INTO quote_groups (id, name) VALUES (1, ?)', ['版本库'])
    await conn.execute(
      'INSERT INTO quote_items (id, revision, group_id, value, tags_json) VALUES (9, 5, 1, ?, ?)',
      ['当前内容', '[]'],
    )

    const restored = await restoreObjectVersionSnapshot(conn, {
      target_type: 'quote_item',
      target_id: 9,
      target_key: '9',
    }, {
      id: 9,
      groupId: 1,
      value: '历史内容',
      tags: ['旧标签'],
      enabled: true,
      weight: 2,
      pinned: false,
      deletedAt: null,
    }, {
      normalizeTags: (value) => value,
      normalizedWeight: (value) => value,
      syncItemTags: async () => undefined,
    })

    assert.equal(restored.after.value, '历史内容')
    assert.equal(restored.after.revision, 6)
  } finally {
    await conn.end()
  }
})

test('restoring a material version locks the row and increments its optimistic revision', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await conn.query(`CREATE TABLE material_groups (id INTEGER PRIMARY KEY, name TEXT)`)
    await conn.query(`CREATE TABLE material_items (
      id INTEGER PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 1,
      group_id INTEGER,
      item_type TEXT,
      title TEXT,
      value TEXT,
      tags_json TEXT,
      enabled INTEGER,
      weight REAL,
      content_hash TEXT,
      note TEXT,
      favorite INTEGER,
      pinned INTEGER,
      source_meta_json TEXT,
      deleted_at TEXT,
      deleted_by TEXT,
      created_at TEXT,
      updated_at TEXT
    )`)
    await conn.query(`CREATE TABLE material_assets (
      id INTEGER PRIMARY KEY, item_id INTEGER, asset_type TEXT, file_name TEXT, file_path TEXT,
      mime_type TEXT, file_size INTEGER, content_hash TEXT, source_meta_json TEXT,
      thumbnail_path TEXT, thumbnail_mime_type TEXT, thumbnail_size INTEGER, sort_order INTEGER,
      created_at TEXT
    )`)
    await conn.query(`CREATE TABLE material_source_artifacts (
      item_id INTEGER, revision INTEGER, schema_version INTEGER, source_kind TEXT, primary_mime_type TEXT,
      manifest_sha256 TEXT, byte_length INTEGER, captured_at TEXT, artifact_json TEXT
    )`)
    await conn.execute('INSERT INTO material_groups (id, name) VALUES (1, ?)', ['库'])
    await conn.execute(
      `INSERT INTO material_items
        (id, revision, group_id, item_type, title, value, tags_json, enabled, weight, favorite, pinned)
       VALUES (4, 3, 1, 'text', '现在', '当前正文', '[]', 1, 1, 0, 0)`,
    )
    const calls = []
    const originalExecute = conn.execute.bind(conn)
    conn.execute = async (sql, params) => {
      calls.push(`${sql}`)
      return originalExecute(sql, params)
    }
    const restored = await restoreObjectVersionSnapshot(conn, {
      target_type: 'material_item',
      target_id: 4,
      target_key: '4',
    }, {
      id: 4,
      groupId: 1,
      itemType: 'text',
      title: '过去',
      value: '历史正文',
      tags: [],
      enabled: true,
      weight: 1,
      favorite: false,
      pinned: false,
      deletedAt: null,
    }, {
      normalizeTags: (value) => value,
      normalizedWeight: (value) => value,
      syncItemTags: async () => undefined,
    })
    assert.equal(restored.after.value, '历史正文')
    assert.match(calls.join('\n'), /FOR UPDATE/)
    assert.match(calls.join('\n'), /revision = revision \+ 1/)
    const [[row]] = await originalExecute('SELECT revision, value FROM material_items WHERE id = 4')
    assert.equal(row.revision, 4)
    assert.equal(row.value, '历史正文')
  } finally {
    await conn.end()
  }
})


test('version summaries keep legacy labels and restore eligibility without transferring snapshots', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await conn.query(`CREATE TABLE data_versions (
    id INTEGER PRIMARY KEY, target_type TEXT, target_id INTEGER, target_key TEXT, target_label TEXT,
    action TEXT, operation_key TEXT, actor_label TEXT, source_device TEXT,
    before_json TEXT, after_json TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`)
  const samples = [
    [{ name: '原名称' }, { name: '新名称', value: '正文'.repeat(20000) }],
    [{ title: '旧标题' }, null],
    [null, { name: null, title: '  标题  ', value: '长内容'.repeat(10000) }],
    [{ value: '正文'.repeat(20000) }, {}],
    [{ kind: 'timer' }, { name: '', title: '不能越过空名称回退' }],
    [[], null],
    [{ name: '旧名称' }, []],
  ]
  for (const [index, [before, after]] of samples.entries()) {
    await conn.execute('INSERT INTO data_versions (id, target_type, target_id, action, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?)',
      [index + 1, 'material_group', index + 1, 'edit', JSON.stringify(before), JSON.stringify(after)])
  }
  let wireBytes = 0
  const measured = { query: async (...args) => {
    const result = await conn.query(...args)
    wireBytes += Buffer.byteLength(JSON.stringify(result))
    return result
  } }
  const full = await loadObjectVersions(measured)
  const fullBytes = wireBytes
  wireBytes = 0
  const summary = await loadObjectVersions(measured, { includeChanges: false })
  const summaryBytes = wireBytes
  const metadata = (row) => Object.fromEntries(Object.entries(row).filter(([key]) => !['changes', 'changesLoaded'].includes(key)))
  assert.deepEqual(summary.map(metadata), full.map(metadata))
  assert.ok(summary.every((row) => row.changesLoaded === false && row.changes.length === 0))
  assert.ok(summaryBytes * 20 < fullBytes, `摘要 ${summaryBytes} B / 完整快照 ${fullBytes} B`)
  const detail = await loadObjectVersions(conn, { versionId: 1, includeChanges: true, limit: 1 })
  assert.equal(detail.length, 1)
  assert.equal(detail[0].id, 1)
  assert.deepEqual(detail[0], full.find((row) => row.id === 1))
  t.diagnostic(`版本列表 SQL 返回数据：${fullBytes} B → ${summaryBytes} B（SQLite 样本）`)
})
