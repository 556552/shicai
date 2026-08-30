import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations, validateSchemaMigrationImplementations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

const relationSchema = JSON.stringify({
  fields: [
    { id: 'references', name: '引用', type: 'relation', relationTypeKey: 'references' },
    { id: 'missing', name: '缺失类型', type: 'relation', relationTypeKey: 'missing_type' },
  ],
})

function createV73Connection(options = {}) {
  const items = options.items ?? Array.from({ length: 201 }, (_item, index) => ({
    id: index + 1,
    group_id: 1,
    custom_fields_json: JSON.stringify({
      references: [index === 200 ? 1 : 201],
      missing: [index === 200 ? 1 : 201],
    }),
  }))
  const activeIds = new Set(items.map((item) => item.id))
  const relations = new Set()
  const itemCursors = []
  const relationBatchSizes = []
  const statements = []

  const query = async (sql, params = []) => {
    const normalized = `${sql}`.replace(/\s+/g, ' ').trim()
    statements.push(normalized)
    if (normalized.startsWith('SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES')) {
      return [[{ name: params[0] }]]
    }
    if (normalized.startsWith('ALTER TABLE material_relation_types ADD COLUMN learning_role')) {
      return [{ affectedRows: 1 }]
    }
    if (normalized.includes('FROM material_items WHERE id > ?')) {
      const cursor = Number(params[0] ?? 0)
      itemCursors.push(cursor)
      return [items.filter((item) => item.id > cursor).slice(0, 200)]
    }
    if (normalized.startsWith('SELECT id, field_schema_json FROM material_groups WHERE id IN')) {
      return [[{ id: 1, field_schema_json: relationSchema }]]
    }
    if (normalized.startsWith('SELECT id FROM material_items WHERE deleted_at IS NULL AND id IN')) {
      return [params.filter((id) => activeIds.has(Number(id))).map((id) => ({ id: Number(id) }))]
    }
    if (normalized.startsWith('SELECT type_key FROM material_relation_types WHERE type_key IN')) {
      return [params.filter((key) => key === 'related' || key === 'references').map((type_key) => ({ type_key }))]
    }
    if (normalized.startsWith('INSERT INTO material_relations')) {
      if (options.insertError) throw options.insertError
      const values = params[0] ?? []
      relationBatchSizes.push(values.length)
      for (const value of values) relations.add(`${value[0]}:${value[1]}:${value[2]}`)
      return [{ affectedRows: values.length }]
    }
    return [[]]
  }
  const execute = async (sql) => {
    statements.push(`${sql}`.replace(/\s+/g, ' ').trim())
    return [{ affectedRows: 1 }]
  }
  return {
    conn: { driver: 'mysql', execute, query },
    state: { itemCursors, relationBatchSizes, relations, statements },
  }
}

test('v73 repairs valid relations in bounded batches and skips stale relation metadata', async () => {
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 73)
  const { conn, state } = createV73Connection()

  await migration.up(conn)

  assert.deepEqual(state.itemCursors, [0, 200])
  assert.ok(state.relationBatchSizes.length > 0)
  assert.ok(state.relationBatchSizes.every((size) => size <= 250))
  assert.equal([...state.relations].every((key) => key.endsWith(':references')), true)
  assert.equal(state.relations.has('1:201:references'), true)
  assert.equal(state.statements.some((sql) => sql.includes('ON DUPLICATE KEY UPDATE id = id')), true)
  assert.equal(state.statements.some((sql) => sql.startsWith('INSERT IGNORE INTO material_relations')), false)
})

test('v73 propagates transport failures instead of recording a partial migration as complete', async () => {
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 73)
  const transportError = Object.assign(new Error('connection lost'), { code: 'ECONNRESET' })
  const { conn } = createV73Connection({ insertError: transportError })

  await assert.rejects(migration.up(conn), (error) => error === transportError)
})

test('an existing database recorded through v72 still runs v73 repair and the repair is reentrant', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 73)
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS.filter((entry) => entry.version < 71))
    const [groupResult] = await connection.execute(
      'INSERT INTO material_groups (name, field_schema_json) VALUES (?, ?)',
      ['v71-test', JSON.stringify({ fields: JSON.parse(relationSchema).fields.slice(0, 1) })],
    )
    const groupId = Number(groupResult.insertId)
    const [targetResult] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value, tags_json) VALUES (?, 'text', 'target', '[]')",
      [groupId],
    )
    const targetId = Number(targetResult.insertId)
    const [sourceResult] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value, tags_json, custom_fields_json) VALUES (?, 'text', 'source', '[]', ?)",
      [groupId, JSON.stringify({ references: [targetId] })],
    )

    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS.filter((entry) => entry.version <= 72))
    await connection.execute('DELETE FROM material_relations')
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    await migration.up(connection)

    const [rows] = await connection.query(
      'SELECT source_item_id, target_item_id, type_key FROM material_relations WHERE type_key = ?',
      ['references'],
    )
    assert.deepEqual(rows, [{
      source_item_id: Math.min(Number(sourceResult.insertId), targetId),
      target_item_id: Math.max(Number(sourceResult.insertId), targetId),
      type_key: 'references',
    }])
    const [metadata] = await connection.query(
      'SELECT version, name, fingerprint FROM schema_migrations WHERE version >= 71 ORDER BY version',
    )
    assert.deepEqual(metadata, SCHEMA_MIGRATIONS.filter((entry) => entry.version >= 71).map((entry) => ({
      version: entry.version,
      name: entry.name,
      fingerprint: entry.fingerprint,
    })))
  } finally {
    await connection.end()
  }
})

test('v71 stays frozen while v73 hashes the bounded repair implementation', () => {
  const frozenMigration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 71)
  const repairMigration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 73)
  assert.equal(frozenMigration.implementationHash, '65b110a84219f2c3f723d129db6f3e36b8e0dad99dd820b4b5c9b82383f5ce80')
  validateSchemaMigrationImplementations([frozenMigration, repairMigration])
})
