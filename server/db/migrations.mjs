import { AsyncLocalStorage } from 'node:async_hooks'
import { createDatabaseConnection, createDatabasePool, createMysqlConnection } from './connection.mjs'
import { DEFAULT_SETTINGS, loadSettings, saveSettingsToDb } from './settings.mjs'
import { readDbConfig } from './config.mjs'

const SCHEMA_MIGRATION_LOCK_TIMEOUT_SECONDS = 30
const connectionScope = new AsyncLocalStorage()
let activePoolEntry = null

export async function ensureSchemaMigrationsTable(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INT UNSIGNED NOT NULL,
      name VARCHAR(120) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)
}

export async function runSchemaMigrations(conn, migrations = []) {
  await withSchemaMigrationLock(conn, async () => {
    await runSchemaMigrationsUnlocked(conn, migrations)
  })
}

async function runSchemaMigrationsUnlocked(conn, migrations = []) {
  await ensureSchemaMigrationsTable(conn)
  const [rows] = await conn.query('SELECT version FROM schema_migrations')
  const appliedVersions = new Set(rows.map((row) => Number(row.version)))

  for (const migration of migrations) {
    if (appliedVersions.has(migration.version)) continue
    await migration.up(conn)
    await conn.execute(
      'INSERT INTO schema_migrations (version, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)',
      [migration.version, migration.name],
    )
  }
}

async function withSchemaMigrationLock(conn, task) {
  if (conn.driver === 'sqlite') return task()
  const [databaseRows] = await conn.query('SELECT DATABASE() AS database_name')
  const databaseName = `${databaseRows[0]?.database_name ?? 'default'}`.replace(/[^A-Za-z0-9_-]/g, '_')
  const lockName = `random-token-studio:${databaseName}:schema`.slice(0, 64)
  const [lockRows] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [
    lockName,
    SCHEMA_MIGRATION_LOCK_TIMEOUT_SECONDS,
  ])
  if (Number(lockRows[0]?.acquired ?? 0) !== 1) {
    throw new Error('数据库迁移锁获取超时，请稍后重试')
  }
  try {
    return await task()
  } finally {
    await conn.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => undefined)
  }
}

export async function ensureDatabase(config, migrations = []) {
  let serverConn
  let conn
  try {
    if (config.driver === 'mysql') {
      serverConn = await createMysqlConnection(config, false)
      await serverConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${config.database.trim()}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      )
    }
    conn = await createDatabaseConnection(config)
    await runSchemaMigrations(conn, migrations)
    const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
    await saveSettingsToDb(conn, settings)
  } finally {
    await serverConn?.end()
    await conn?.end()
  }
}

export async function withMigratedConnection(migrations, handler) {
  const config = await readDbConfig()
  const entry = poolEntryFor(config, migrations)
  const scoped = connectionScope.getStore()
  // 中文注释：业务命令刷新完整数据时会嵌套访问数据库，复用当前租约可避免连接池被并发请求互相占满。
  if (scoped?.active && scoped.entry === entry) return handler(scoped.conn)

  let conn
  let scope
  entry.leases += 1
  try {
    await entry.ready
    conn = await entry.pool.getConnection()
    scope = { active: true, conn, entry }
    return await connectionScope.run(scope, () => handler(conn))
  } finally {
    if (scope) scope.active = false
    if (conn) {
      await conn.rollback().catch(() => undefined)
      conn.release()
    }
    entry.leases -= 1
    closeRetiredPool(entry)
  }
}

function poolEntryFor(config, migrations) {
  const fingerprint = config.driver === 'sqlite'
    ? JSON.stringify(['sqlite', config.path])
    : JSON.stringify(['mysql', config.host.trim(), Number(config.port), config.user.trim(), config.password ?? '', config.database.trim()])
  if (activePoolEntry?.fingerprint === fingerprint) return activePoolEntry

  const previous = activePoolEntry
  const entry = {
    fingerprint,
    pool: createDatabasePool(config),
    leases: 0,
    retired: false,
    ready: null,
  }
  entry.ready = ensureDatabase(config, migrations).catch((error) => {
    entry.retired = true
    if (activePoolEntry === entry) activePoolEntry = null
    closeRetiredPool(entry)
    throw error
  })
  activePoolEntry = entry
  if (previous) {
    previous.retired = true
    closeRetiredPool(previous)
  }
  return entry
}

function closeRetiredPool(entry) {
  if (!entry?.retired || entry.leases > 0 || entry.closing) return
  entry.closing = true
  void entry.pool.end().catch(() => undefined)
}
