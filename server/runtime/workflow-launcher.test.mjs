import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createWorkflowsRepository } from '../domain/workflows.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createServerCommandContext } from './core.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

function installPayload(requestId, name = '题库练习') {
  return {
    workflowKey: 'question-practice',
    workflowVersion: 1,
    name,
    groupName: '练习题库',
    requestId,
    contentMode: 'sample',
    items: [
      { title: '问题一', text: '问题一\n答案：A', tags: ['题库'] },
      { title: '问题二', text: '问题二\n答案：B', tags: ['题库'] },
    ],
    config: {
      display: { presetId: 'exam', defaultMode: 'auto' },
      random: { countRequested: 5, allowRepeat: false },
      import: { splitOptions: { mode: 'heading' } },
      automation: [{ kind: 'memory_reminder', patch: { intervalMinutes: 60 } }],
    },
    definition: { id: 'question-practice', name },
    setup: { contentMode: 'sample', generationCount: 5 },
  }
}

function repository(connection, overrides = {}) {
  return createWorkflowsRepository({
    ...createServerCommandContext(),
    actorLabel: () => 'test',
    sha256: (value) => createHash('sha256').update(value).digest('hex'),
    withConfiguredConn: (handler) => handler(connection),
    withConfiguredReadConn: (handler) => handler(connection),
    ...overrides,
  })
}

test('workflow installation is atomic, idempotent and keeps automation unchanged', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const workflows = repository(connection)
    const payload = installPayload('workflow-test-request-0001')
    const [initialAutomationRows] = await connection.query('SELECT COUNT(*) AS count FROM automation_tasks')
    const first = await workflows.install_workflow(payload)
    const repeated = await workflows.install_workflow(payload)

    assert.equal(first.reused, false)
    assert.equal(repeated.reused, true)
    assert.equal(repeated.instance.id, first.instance.id)
    assert.equal(first.instance.installedItemIds.length, 2)
    assert.equal(first.instance.config.random.countRequested, 2)
    assert.deepEqual(first.instance.config.automation, payload.config.automation)

    const [[groupCount], [itemCount], [instanceCount], [automationCount], [artifactCount]] = await Promise.all([
      connection.query('SELECT COUNT(*) AS count FROM material_groups WHERE deleted_at IS NULL'),
      connection.query('SELECT COUNT(*) AS count FROM material_items WHERE deleted_at IS NULL'),
      connection.query('SELECT COUNT(*) AS count FROM workflow_instances'),
      connection.query('SELECT COUNT(*) AS count FROM automation_tasks'),
      connection.query('SELECT COUNT(*) AS count FROM material_source_artifacts'),
    ])
    assert.equal(Number(groupCount[0].count), 2)
    assert.equal(Number(itemCount[0].count), 2)
    assert.equal(Number(instanceCount[0].count), 1)
    assert.equal(Number(automationCount[0].count), Number(initialAutomationRows[0].count))
    assert.equal(Number(artifactCount[0].count), 2)
    const settings = await createServerCommandContext().loadSettings(connection)
    assert.equal(settings.defaultGroupId, first.instance.groupId)
    assert.equal(settings.defaultAllowRepeat, false)
    assert.deepEqual(settings.generationSourceScope, { kind: 'group', categoryId: null, groupId: first.instance.groupId })

    const state = await workflows.load_workflow_launcher_state()
    assert.equal(state.eligibleForFirstRun, false)
    assert.equal(state.onboardingVersion, 1)
    assert.equal(state.instances[0].groupName, '练习题库')
  } finally {
    await connection.end()
  }
})

test('workflow installation rolls back every row when a late installation step fails', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const workflows = repository(connection, {
      syncMaterialGroupTags: async () => { throw new Error('simulated tag failure') },
    })
    await assert.rejects(
      workflows.install_workflow(installPayload('workflow-test-request-0002')),
      /simulated tag failure/,
    )
    const [[groups], [items], [instances], [artifacts]] = await Promise.all([
      connection.query('SELECT COUNT(*) AS count FROM material_groups'),
      connection.query('SELECT COUNT(*) AS count FROM material_items'),
      connection.query('SELECT COUNT(*) AS count FROM workflow_instances'),
      connection.query('SELECT COUNT(*) AS count FROM material_source_artifacts'),
    ])
    assert.equal(Number(groups[0].count), 1)
    assert.equal(Number(items[0].count), 0)
    assert.equal(Number(instances[0].count), 0)
    assert.equal(Number(artifacts[0].count), 0)
  } finally {
    await connection.end()
  }
})

test('workflow undo removes an untouched install but preserves a group with later user content', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const workflows = repository(connection)
    const untouched = await workflows.install_workflow(installPayload('workflow-test-request-0003', '题库 A'))
    const removed = await workflows.undo_workflow_install({ instanceId: untouched.instance.id, reason: 'test' })
    assert.equal(removed.groupRemoved, true)
    const [removedGroups] = await connection.execute('SELECT deleted_at FROM material_groups WHERE id = ?', [untouched.instance.groupId])
    assert.ok(removedGroups[0].deleted_at)

    const changed = await workflows.install_workflow(installPayload('workflow-test-request-0004', '题库 B'))
    await connection.execute(
      "INSERT INTO material_items (group_id, item_type, title, value, enabled, weight) VALUES (?, 'text', '用户新增', '不能删除', 1, 1)",
      [changed.instance.groupId],
    )
    const preserved = await workflows.undo_workflow_install({ instanceId: changed.instance.id, reason: 'test' })
    assert.equal(preserved.groupRemoved, false)
    const [preservedGroups] = await connection.execute('SELECT deleted_at FROM material_groups WHERE id = ?', [changed.instance.groupId])
    assert.equal(preservedGroups[0].deleted_at, null)
    const [instanceRows] = await connection.execute('SELECT status FROM workflow_instances WHERE id = ?', [changed.instance.id])
    assert.equal(instanceRows[0].status, 'archived')

    const edited = await workflows.install_workflow(installPayload('workflow-test-request-0005', '题库 C'))
    await connection.execute(
      'UPDATE material_items SET value = ? WHERE id = ?',
      ['用户修改后的题目', edited.instance.installedItemIds[0]],
    )
    const editedPreserved = await workflows.undo_workflow_install({ instanceId: edited.instance.id, reason: 'test' })
    assert.equal(editedPreserved.groupRemoved, false)
    const [editedGroups] = await connection.execute('SELECT deleted_at FROM material_groups WHERE id = ?', [edited.instance.groupId])
    assert.equal(editedGroups[0].deleted_at, null)
  } finally {
    await connection.end()
  }
})

test('workflow undo restores the exact pre-install settings snapshot', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const context = createServerCommandContext()
    const [groupResult] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['原默认素材库'])
    const originalGroupId = Number(groupResult.insertId)
    const originalSettings = {
      ...await context.loadSettings(connection),
      defaultGroupId: originalGroupId,
      generationSourceScope: { kind: 'custom', groupIds: [1, originalGroupId] },
      defaultAllowRepeat: true,
      defaultOutputFormat: 'comma',
      includeIndex: true,
    }
    await context.saveSettingsToDb(connection, originalSettings)
    const payload = installPayload('workflow-test-request-settings-0001')
    payload.config.random = {
      ...payload.config.random,
      outputFormat: 'lines',
      includeIndex: false,
    }
    const workflows = repository(connection)
    const installed = await workflows.install_workflow(payload)
    assert.deepEqual(installed.instance.setup._installation.settings.before, {
      defaultGroupId: originalGroupId,
      generationSourceScope: { kind: 'custom', groupIds: [1, originalGroupId] },
      defaultAllowRepeat: true,
      defaultOutputFormat: 'comma',
      includeIndex: true,
    })

    const undone = await workflows.undo_workflow_install({ instanceId: installed.instance.id, reason: 'test' })
    assert.match(undone.message, /安装前设置已恢复/)
    const restored = await context.loadSettings(connection)
    assert.equal(restored.defaultGroupId, originalGroupId)
    assert.deepEqual(restored.generationSourceScope, { kind: 'custom', groupIds: [1, originalGroupId] })
    assert.equal(restored.defaultAllowRepeat, true)
    assert.equal(restored.defaultOutputFormat, 'comma')
    assert.equal(restored.includeIndex, true)
  } finally {
    await connection.end()
  }
})

test('workflow undo preserves settings changed by the user after installation', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const context = createServerCommandContext()
    const [groupResult] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['用户选择素材库'])
    const userGroupId = Number(groupResult.insertId)
    await context.saveSettingsToDb(connection, {
      ...await context.loadSettings(connection),
      defaultGroupId: userGroupId,
      generationSourceScope: { kind: 'group', categoryId: null, groupId: userGroupId },
      defaultAllowRepeat: true,
      defaultOutputFormat: 'comma',
      includeIndex: false,
    })
    const payload = installPayload('workflow-test-request-settings-0002')
    payload.config.random = {
      ...payload.config.random,
      outputFormat: 'lines',
      includeIndex: true,
    }
    const workflows = repository(connection)
    const installed = await workflows.install_workflow(payload)
    const installedSettings = await context.loadSettings(connection)
    await context.saveSettingsToDb(connection, {
      ...installedSettings,
      defaultGroupId: userGroupId,
      defaultOutputFormat: 'table',
    })

    const undone = await workflows.undo_workflow_install({ instanceId: installed.instance.id, reason: 'test' })
    assert.match(undone.message, /后续调整的设置已保留/)
    const restored = await context.loadSettings(connection)
    assert.equal(restored.defaultGroupId, userGroupId)
    assert.deepEqual(restored.generationSourceScope, { kind: 'group', categoryId: null, groupId: userGroupId })
    assert.equal(restored.defaultOutputFormat, 'table')
    assert.equal(restored.defaultAllowRepeat, true)
    assert.equal(restored.includeIndex, false)
  } finally {
    await connection.end()
  }
})

test('workflow launcher excludes instances whose material group is archived or deleted', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const workflows = repository(connection)
    const installed = await workflows.install_workflow(installPayload('workflow-test-request-state-0001'))
    assert.equal((await workflows.load_workflow_launcher_state()).instances.length, 1)

    await connection.execute('UPDATE material_groups SET archived = 1 WHERE id = ?', [installed.instance.groupId])
    assert.equal((await workflows.load_workflow_launcher_state()).instances.length, 0)

    await connection.execute('UPDATE material_groups SET archived = 0, deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [installed.instance.groupId])
    assert.equal((await workflows.load_workflow_launcher_state()).instances.length, 0)
  } finally {
    await connection.end()
  }
})


test('workflow undo preserves an installed library after it is moved into a module container', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const workflows = repository(connection)
    const installed = await workflows.install_workflow(installPayload('workflow-test-module-move-0001'))
    const [parent] = await connection.execute("INSERT INTO material_groups (name, content_mode) VALUES ('用户整理的课程', 'modules')")
    await connection.execute('UPDATE material_groups SET parent_group_id = ? WHERE id = ?', [parent.insertId, installed.instance.groupId])
    const undone = await workflows.undo_workflow_install({ instanceId: installed.instance.id, reason: 'test' })
    assert.equal(undone.groupRemoved, false)
    const [[instance]] = await connection.execute('SELECT status FROM workflow_instances WHERE id = ?', [installed.instance.id])
    assert.equal(instance.status, 'archived')
    const [[group]] = await connection.execute('SELECT parent_group_id, deleted_at FROM material_groups WHERE id = ?', [installed.instance.groupId])
    assert.equal(group.parent_group_id, Number(parent.insertId))
    assert.equal(group.deleted_at, null)
    const [[items]] = await connection.execute('SELECT COUNT(*) AS total FROM material_items WHERE group_id = ? AND deleted_at IS NULL', [installed.instance.groupId])
    assert.equal(Number(items.total), 2)
  } finally { await connection.end() }
})