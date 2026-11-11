import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createImportsRepository } from '../domain/imports.repository.mjs'
import { createLearningRepository } from '../domain/learning.repository.mjs'
import { createWorkflowsRepository } from '../domain/workflows.repository.mjs'
import { createBackupData } from './backup-create.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { createServerCommandContext } from './core.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { groupInstallFingerprint } from './workflow-install-fingerprint.mjs'

async function openDatabase() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  return conn
}

test('import transaction failures abort the batch without reporting rolled-back items as saved', async () => {
  const db = await openDatabase()
  try {
    await db.execute("INSERT INTO material_groups (name) VALUES ('transaction-test')")
    await db.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('transaction-test', 1, 'running', 'worker', 2)")
    for (let index = 1; index <= 2; index++) {
      await db.execute("INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, text_content, status, sort_order) VALUES (1, ?, 1, 'text', ?, 'uploaded', ?)", [`item-${index}`, `text-${index}`, index])
    }
    let inserts = 0
    let transactionActive = false
    const conn = {
      driver: db.driver,
      query: db.query.bind(db),
      execute: async (sql, params) => {
        // 模拟 InnoDB 选中本事务为死锁受害者后整笔回滚，而不是模拟 SQLite 本身的行为。
        if (/INSERT INTO material_items\s/.test(sql) && ++inserts === 2) {
          await db.rollback()
          transactionActive = false
          throw Object.assign(new Error('injected deadlock'), { code: 'ER_LOCK_DEADLOCK' })
        }
        return db.execute(sql, params)
      },
      beginTransaction: async () => { await db.beginTransaction(); transactionActive = true },
      commit: async () => { if (transactionActive) await db.commit(); transactionActive = false },
      rollback: async () => { if (transactionActive) await db.rollback(); transactionActive = false },
    }
    const repository = createImportsRepository({ ...createServerCommandContext(), withConfiguredConn: (handler) => handler(conn), withConfiguredReadConn: (handler) => handler(conn), actorLabel: () => 'test' })
    await assert.rejects(repository.commit_import_session({ sessionId: 1, _queueWorkerId: 'worker', requestId: 'transaction-test', clientItemIds: ['item-1', 'item-2'] }, {}), { code: 'ER_LOCK_DEADLOCK' })
    const [materials] = await db.query('SELECT id FROM material_items')
    const [items] = await db.query('SELECT status, material_item_id FROM import_items')
    assert.equal(materials.length, 0)
    assert.deepEqual(items.map((row) => [row.status, row.material_item_id]), [['uploaded', null], ['uploaded', null]])
  } finally { await db.end() }
})

test('backup memory learning sessions and attempts use card IDs, including IDs overlapping history IDs', async () => {
  const conn = await openDatabase()
  try {
    await conn.execute("INSERT INTO material_groups (name) VALUES ('memory-test')")
    await conn.execute("INSERT INTO generation_history (count_requested, allow_repeat, output_format, include_index, result) VALUES (1, 0, 'lines', 0, 'history')")
    for (const key of ['first', 'second']) {
      await conn.execute("INSERT INTO memory_cards (history_id, item_key, front, answer, snapshot_json) VALUES (1, ?, ?, ?, '{}')", [key, `front-${key}`, `answer-${key}`])
    }
    for (const id of [1, 2]) {
      await conn.execute("INSERT INTO learning_sessions (method_id, source_type, source_id, source_title, steps_json) VALUES ('active-recall', 'memory', ?, ?, '[]')", [id, `card-${id}`])
      await conn.execute("INSERT INTO learning_attempts (session_id, step_key, action_type, object_type, object_id) VALUES (?, 'recall', 'submit', 'memory', ?)", [id, id])
    }
    const backup = await createBackupData(conn, { assetMode: 'omit' })
    assert.deepEqual(backup.learningSessions.map((row) => row.sourceBackupId), ['memory-card-1', 'memory-card-2'])
    assert.deepEqual(backup.learningAttempts.map((row) => row.objectBackupId), ['memory-card-1', 'memory-card-2'])
    await restoreBackupData(conn, backup)
    const [sessions] = await conn.query('SELECT id FROM learning_sessions ORDER BY id')
    const learning = createLearningRepository({ withConfiguredConn: (handler) => handler(conn) })
    for (const [index, session] of sessions.entries()) {
      const source = await learning.load_learning_source({ sessionId: session.id })
      assert.match(JSON.stringify(source), new RegExp(`answer-${['first', 'second'][index]}`))
    }
    const [attempts] = await conn.query('SELECT a.object_id, s.source_id FROM learning_attempts a JOIN learning_sessions s ON s.id = a.session_id ORDER BY a.id')
    assert.ok(attempts.every((row) => Number(row.object_id) === Number(row.source_id)))
  } finally { await conn.end() }
})

test('backup restores workflow state and references while preserving safe undo checks', async () => {
  for (const edit of ['none', 'item', 'group', 'description', 'legacy', 'legacy-description']) {
    const conn = await openDatabase()
    try {
      const context = { ...createServerCommandContext(), withConfiguredConn: (handler) => handler(conn), actorLabel: () => 'test' }
      const workflows = createWorkflowsRepository(context)
      const installed = await workflows.install_workflow({ requestId: 'backup-workflow', workflowKey: 'test-flow', workflowVersion: 1, name: '工作流', groupName: '工作流素材', contentMode: 'sample', setup: {}, config: { random: {}, display: {} }, definition: {}, items: [{ title: '问题', text: '原始素材', tags: [] }] }, {})
      const [before] = await conn.query('SELECT * FROM workflow_instances')
      assert.equal(before.length, 1)
      const groupId = Number(before[0].group_id)
      if (edit === 'item') {
        // 主正文备份会优先采用来源工件，改标题才能让 fingerprint 在恢复后仍判定为已改。
        await conn.execute("UPDATE material_items SET title = '用户改标题', value = '用户修改' WHERE group_id = ?", [groupId])
      }
      if (edit === 'group') await conn.execute("UPDATE material_groups SET name = '用户重命名' WHERE id = ?", [groupId])
      const descriptionEdited = edit === 'description' || edit === 'legacy-description'
      if (descriptionEdited) await conn.execute("UPDATE material_groups SET description = '用户填写的使用说明' WHERE id = ?", [groupId])
      const backup = await createBackupData(conn, { assetMode: 'omit' })
      assert.equal(backup.workflowInstances.length, 1)
      assert.equal(backup.workflowInstances[0].setup._installation.groupUnchangedAtBackup, edit !== 'group' && !descriptionEdited)
      // 旧格式缺少一致性标记时不能靠恢复后的新 ID 重建删除资格。
      if (edit.startsWith('legacy')) delete backup.workflowInstances[0].setup._installation.groupUnchangedAtBackup
      await restoreBackupData(conn, backup)
      const [[restored]] = await conn.query('SELECT * FROM workflow_instances')
      assert.notEqual(Number(restored.group_id), groupId)
      const [[item]] = await conn.query('SELECT id FROM material_items WHERE group_id = ?', [restored.group_id])
      assert.deepEqual(JSON.parse(restored.installed_item_ids_json), [Number(item.id)])
      assert.equal(JSON.parse(restored.setup_json)._installation.settings.after.defaultGroupId, Number(restored.group_id))
      const undone = await workflows.undo_workflow_install({ instanceId: restored.id }, {})
      assert.equal(undone.groupRemoved, edit === 'none', `${edit}: ${JSON.stringify(installed)}`)
      const [[remaining]] = await conn.query('SELECT description, deleted_at FROM material_groups WHERE id = ?', [restored.group_id])
      assert.equal(remaining.deleted_at === null, edit !== 'none')
      if (descriptionEdited) assert.equal(remaining.description, '用户填写的使用说明')
      const legacy = { ...backup }
      delete legacy.workflowInstances
      await restoreBackupData(conn, legacy)
      assert.equal((await conn.query('SELECT id FROM workflow_instances'))[0].length, 0)
    } finally { await conn.end() }
  }
})

test('workflow group fingerprints preserve legacy empty descriptions and detect user descriptions', () => {
  const row = { name: '工作流素材', category_id: null, sort_order: 0, display_config_json: '{}', field_schema_json: null,
    archived: 0, parent_group_id: null, content_mode: 'direct' }
  // 空说明保留既有序列化字节，旧安装快照无需迁移；用户填写的说明必须影响撤销判定。
  const legacy = JSON.stringify({ name: row.name, categoryId: null, sortOrder: 0, displayConfigJson: '{}',
    fieldSchemaJson: null, archived: 0, parentGroupId: null, contentMode: 'direct' })
  for (const description of [undefined, null, '']) {
    assert.equal(groupInstallFingerprint((value) => value, { ...row, description }), legacy)
  }
  assert.notEqual(groupInstallFingerprint((value) => value, { ...row, description: '用户填写的使用说明' }), legacy)
})