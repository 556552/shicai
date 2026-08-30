import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  isSchemaCompatibilityError,
  migrationImplementationHash,
  runSchemaMigrations,
  validateSchemaMigrationPlan,
} from '../server/db/migrations.mjs'
import { SqliteConnection } from '../server/db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

const connections = []

function withImplementationHash(migration) {
  return {
    ...migration,
    implementationHash: migrationImplementationHash(migration.up),
    ...(migration.compatibilityUp
      ? { compatibilityHash: migrationImplementationHash(migration.compatibilityUp) }
      : {}),
  }
}

function createConnection() {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  connections.push(connection)
  return connection
}

afterEach(async () => {
  while (connections.length) await connections.pop().end()
})

describe('schema migration reliability', () => {
  it('creates a new SQLite database with complete fingerprint metadata', async () => {
    const connection = createConnection()

    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)

    const [columns] = await connection.query('PRAGMA table_info(generation_presets)')
    const [metadata] = await connection.query(`
      SELECT version, name, fingerprint
      FROM schema_migrations
      ORDER BY version
    `)
    expect(columns.some((column) => column.name === 'source_scope_json')).toBe(true)
    expect(metadata).toHaveLength(SCHEMA_MIGRATIONS.length)
    expect(metadata.every((row) => `${row.fingerprint ?? ''}`.length > 0)).toBe(true)
  })

  it('upgrades a legacy v27 database, backfills fingerprints and repairs duplicate reviews', async () => {
    const connection = createConnection()
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS.filter((item) => item.version <= 27))
    // 中文注释：从真实 v27 表集构造旧部署差异，避免手写最小夹具遗漏早期核心表。
    await connection.query('ALTER TABLE schema_migrations DROP COLUMN fingerprint')
    await connection.query('ALTER TABLE generation_presets DROP COLUMN source_scope_json')
    await connection.query('DELETE FROM material_groups')
    await connection.query("INSERT INTO material_groups (id, name, display_config_json) VALUES (1, 'legacy', NULL)")
    // 中文注释：复习记录带有外键，旧库夹具同时提供其历史与计划父行，才能真实覆盖重建迁移。
    await connection.query("INSERT INTO generation_history (id, count_requested, allow_repeat, output_format, include_index, result) VALUES (1, 1, 0, 'text', 0, ''), (2, 1, 0, 'text', 0, '')")
    await connection.query('INSERT INTO memory_plans (id, history_id) VALUES (10, 1), (20, 2)')
    await connection.query('DROP TABLE memory_reviews')
    await connection.query(`
      CREATE TABLE memory_reviews (
        id INTEGER NOT NULL PRIMARY KEY,
        plan_id INTEGER NOT NULL,
        history_id INTEGER NOT NULL DEFAULT 1,
        stage INTEGER NOT NULL,
        interval_minutes INTEGER NOT NULL DEFAULT 0,
        interval_label TEXT NOT NULL DEFAULT '',
        due_at TEXT NOT NULL,
        postponed_until TEXT NULL,
        status TEXT NOT NULL,
        reviewed_at TEXT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `)
    await connection.query(`
      INSERT INTO memory_reviews (id, plan_id, stage, due_at, postponed_until, status)
      VALUES
        (1, 10, 2, '2026-07-21 10:00:00', NULL, 'pending'),
        (2, 10, 1, '2026-07-21 10:00:00', NULL, 'postponed'),
        (3, 10, 3, '2026-07-22 10:00:00', NULL, 'pending'),
        (4, 20, 1, '2026-07-23 10:00:00', NULL, 'pending')
    `)

    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)

    const [presetColumns] = await connection.query('PRAGMA table_info(generation_presets)')
    const [reviews] = await connection.query('SELECT id, status FROM memory_reviews ORDER BY id')
    const [metadata] = await connection.query('SELECT version, fingerprint FROM schema_migrations ORDER BY version')
    const [[group]] = await connection.query('SELECT display_config_json FROM material_groups WHERE id = 1')
    expect(presetColumns.some((column) => column.name === 'source_scope_json')).toBe(true)
    expect(reviews).toEqual([
      { id: 1, status: 'superseded' },
      { id: 2, status: 'postponed' },
      { id: 3, status: 'superseded' },
      { id: 4, status: 'pending' },
    ])
    expect(metadata).toHaveLength(SCHEMA_MIGRATIONS.length)
    expect(metadata.every((row) => `${row.fingerprint ?? ''}`.length > 0)).toBe(true)
    expect(JSON.parse(group.display_config_json)).toMatchObject({ version: 5, markdown: { maxRenderChars: 500000 } })
  })

  it('uses a hashed compatibility path when a published migration is rejected by the database dialect', async () => {
    const connection = createConnection()
    const migration = withImplementationHash({
      version: 1,
      name: 'compatible_migration',
      fingerprint: 'compatible-migration-r1',
      up: async () => {
        const error = new Error('You have an error in your SQL syntax near PRAGMA')
        error.code = 'ER_PARSE_ERROR'
        throw error
      },
      compatibilityUp: async (conn) => conn.query('CREATE TABLE compatibility_result (id INTEGER PRIMARY KEY)'),
    })

    await runSchemaMigrations(connection, [migration])

    const [tables] = await connection.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'compatibility_result'")
    expect(tables).toEqual([{ name: 'compatibility_result' }])
  })

  it('only treats schema dialect failures as compatibility candidates', () => {
    expect(isSchemaCompatibilityError(Object.assign(new Error('invalid syntax'), {
      code: 'ER_PARSE_ERROR',
    }))).toBe(true)
    expect(isSchemaCompatibilityError(new Error('near "KEY": syntax error'))).toBe(true)
    expect(isSchemaCompatibilityError(Object.assign(new Error('connection lost'), {
      code: 'ECONNRESET',
    }))).toBe(false)
    expect(isSchemaCompatibilityError(Object.assign(new Error('access denied'), {
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    }))).toBe(false)
  })

  it('rejects changed metadata after a migration has been recorded', async () => {
    const connection = createConnection()
    const migration = withImplementationHash({
      version: 1,
      name: 'test_migration',
      fingerprint: 'test-migration-r1',
      up: async () => undefined,
    })
    await runSchemaMigrations(connection, [migration])
    await connection.execute(
      'UPDATE schema_migrations SET fingerprint = ? WHERE version = ?',
      ['unexpected-fingerprint', 1],
    )

    await expect(runSchemaMigrations(connection, [migration])).rejects.toMatchObject({
      code: 'SCHEMA_MIGRATION_METADATA_MISMATCH',
    })
  })

  it('rolls back SQLite schema changes and metadata together when a migration fails', async () => {
    const connection = createConnection()
    const migration = withImplementationHash({
      version: 1,
      name: 'failing_migration',
      fingerprint: 'failing-migration-r1',
      up: async (conn) => {
        await conn.query('CREATE TABLE should_rollback (id INTEGER PRIMARY KEY)')
        throw new Error('expected failure')
      },
    })

    await expect(runSchemaMigrations(connection, [migration])).rejects.toThrow('expected failure')

    const [tables] = await connection.query(`
      SELECT name
      FROM sqlite_master
      WHERE type = 'table' AND name IN ('schema_migrations', 'should_rollback')
    `)
    expect(tables).toEqual([])
  })

  it('rejects unordered or duplicate migration metadata before touching the database', () => {
    const up = async () => undefined
    expect(() => validateSchemaMigrationPlan([
      withImplementationHash({ version: 2, name: 'second', fingerprint: 'second-r1', up }),
      withImplementationHash({ version: 1, name: 'first', fingerprint: 'first-r1', up }),
    ])).toThrow(/必须严格递增/)
    expect(() => validateSchemaMigrationPlan([
      withImplementationHash({ version: 1, name: 'first', fingerprint: 'same-r1', up }),
      withImplementationHash({ version: 2, name: 'second', fingerprint: 'same-r1', up }),
    ])).toThrow(/迁移指纹重复/)
  })

  it('keeps implementation hashes stable across LF and CRLF checkouts', () => {
    const up = async () => undefined
    expect(migrationImplementationHash(up, ['first\nsecond']))
      .toBe(migrationImplementationHash(up, ['first\r\nsecond']))
  })
})
