import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isSchemaCompatibilityError,
  runSchemaMigrations,
  validateSchemaMigrationImplementations,
} from '../db/migrations.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

const relationSchema = JSON.stringify({
  fields: [{ id: 'links', name: '关联条目', type: 'relation' }],
})

function createMysqlV46Connection(options = {}) {
  const items = options.items ?? Array.from({ length: 201 }, (_item, index) => ({
    id: index + 1,
    group_id: 1,
    custom_fields_json: JSON.stringify({ links: index < 200 ? [201] : [1, 9999] }),
  }))
  const activeIds = new Set(items.map((item) => item.id))
  const appliedMigrations = []
  const relationKeys = new Set()
  const itemCursors = []
  const relationBatchSizes = []
  const statements = []
  let pendingRebuilds = 0

  const query = async (sql, params = []) => {
    const normalized = `${sql}`.replace(/\s+/g, ' ').trim()
    statements.push(normalized)
    if (normalized === 'SELECT DATABASE() AS database_name') return [[{ database_name: 'rts_test' }]]
    if (normalized.startsWith('SELECT GET_LOCK(')) return [[{ acquired: 1 }]]
    if (normalized.startsWith('SELECT RELEASE_LOCK(')) return [[{ released: 1 }]]
    if (normalized.startsWith('PRAGMA table_info(material_items)')) {
      const error = options.originalError ?? new Error('You have an error in your SQL syntax near PRAGMA')
      if (!options.originalError) error.code = 'ER_PARSE_ERROR'
      throw error
    }
    if (normalized === 'SELECT version, name, fingerprint FROM schema_migrations ORDER BY version') {
      return [appliedMigrations]
    }
    if (
      normalized === 'SELECT id, field_schema_json FROM material_groups'
      || normalized.startsWith('SELECT id, field_schema_json FROM material_groups WHERE id IN')
    ) {
      return [[{ id: 1, field_schema_json: relationSchema }]]
    }
    if (normalized.includes('FROM material_items i WHERE i.id > ?')) {
      const cursor = Number(params[0] ?? 0)
      itemCursors.push(cursor)
      return [items.filter((item) => item.id > cursor).slice(0, 200)]
    }
    if (normalized.startsWith('SELECT id FROM material_items WHERE deleted_at IS NULL AND id IN')) {
      return [params.filter((id) => activeIds.has(Number(id))).map((id) => ({ id: Number(id) }))]
    }
    if (normalized.startsWith('INSERT IGNORE INTO material_relations')) {
      const values = params[0] ?? []
      relationBatchSizes.push(values.length)
      for (const value of values) relationKeys.add(`${value[0]}:${value[1]}:${value[2]}`)
      return [{ affectedRows: values.length }]
    }
    if (normalized.startsWith('INSERT INTO graph_projection_outbox') && normalized.includes('WHERE NOT EXISTS')) {
      if (!pendingRebuilds) pendingRebuilds = 1
      return [{ affectedRows: pendingRebuilds ? 1 : 0 }]
    }
    return [[]]
  }

  const execute = async (sql, params = []) => {
    const normalized = `${sql}`.replace(/\s+/g, ' ').trim()
    statements.push(normalized)
    if (normalized.includes('FROM INFORMATION_SCHEMA.COLUMNS')) {
      return [[{ column_name: 'version' }, { column_name: 'name' }, { column_name: 'fingerprint' }]]
    }
    if (normalized.startsWith('INSERT INTO schema_migrations')) {
      appliedMigrations.push({ version: params[0], name: params[1], fingerprint: params[2] })
      return [{ affectedRows: 1 }]
    }
    return [{ affectedRows: 1 }]
  }

  return {
    conn: { driver: 'mysql', execute, query },
    state: {
      appliedMigrations,
      itemCursors,
      relationBatchSizes,
      relationKeys,
      statements,
      get pendingRebuilds() { return pendingRebuilds },
    },
  }
}

test('v46 falls back from frozen PRAGMA to batched idempotent MySQL migration', async () => {
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 46)
  assert.ok(migration)
  assert.equal(migration.implementationHash, '2ed95dc1eea4842bb68f459a7af3d47cd4104a4f88510c402e0865de912f01f0')
  assert.equal(typeof migration.compatibilityUp, 'function')

  const { conn, state } = createMysqlV46Connection()
  await runSchemaMigrations(conn, [migration])

  assert.deepEqual(state.appliedMigrations, [{
    version: 46,
    name: 'material_relation_graph',
    fingerprint: 'schema-v46-20260730-r1',
  }])
  assert.deepEqual(state.itemCursors, [0, 200])
  assert.ok(state.relationBatchSizes.length > 0)
  assert.ok(state.relationBatchSizes.every((size) => size <= 250))
  assert.ok(state.relationBatchSizes.some((size) => size > 1))
  assert.equal(state.relationKeys.has('1:201:related'), true)
  assert.equal([...state.relationKeys].some((key) => key.includes('9999')), false)
  assert.equal(state.pendingRebuilds, 1)

  const relationCount = state.relationKeys.size
  await migration.compatibilityUp(conn)
  assert.equal(state.relationKeys.size, relationCount)
  assert.equal(state.pendingRebuilds, 1)
  assert.equal(state.statements.filter((sql) => sql.startsWith('PRAGMA')).length, 1)
  assert.equal(state.statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS material_relations')), true)
  assert.equal(state.statements.some((sql) => sql.startsWith('INSERT IGNORE INTO material_relations') && sql.endsWith('VALUES ?')), true)
  // 两次完整兼容迁移各加载一次组 schema，而不是在 201 条素材的两页中重复读取。
  assert.equal(state.statements.filter((sql) => sql.startsWith('SELECT id, field_schema_json FROM material_groups WHERE id IN')).length, 2)
})

test('v46 rejects oversized legacy relation JSON before parsing it', async () => {
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 46)
  const { conn } = createMysqlV46Connection({
    items: [{ id: 1, group_id: 1, custom_fields_json: 'x'.repeat(4 * 1024 * 1024 + 1) }],
  })

  await assert.rejects(migration.compatibilityUp(conn), /自定义字段超过 4MB/)
})

test('migration compatibility does not hide transport or permission failures', async () => {
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 46)
  const transportError = Object.assign(new Error('connection lost'), { code: 'ECONNRESET' })
  const { conn } = createMysqlV46Connection({ originalError: transportError })

  assert.equal(isSchemaCompatibilityError(transportError), false)
  await assert.rejects(runSchemaMigrations(conn, [migration]), (error) => error === transportError)
})

test('v46 original and compatibility implementation hashes remain valid', () => {
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 46)
  validateSchemaMigrationImplementations([migration])
})