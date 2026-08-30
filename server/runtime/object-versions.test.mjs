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
