import { createMysqlConnection } from './connection.mjs'
import { DEFAULT_SETTINGS, loadSettings, saveSettingsToDb } from './settings.mjs'
import { readDbConfig } from './config.mjs'

const SCHEMA_MIGRATION_LOCK_TIMEOUT_SECONDS = 30

// 中文注释：是什么：确保迁移记录表存在；为什么：所有 domain schema 迁移都依赖版本记录；用处：初始化和命令连接前检查；目的：把迁移基础设施从业务迁移中拆出。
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

// 中文注释：是什么：执行未应用的 schema 迁移；为什么：domain 只提供迁移列表，不应关心版本表读写；用处：数据库初始化和每次业务连接；目的：统一迁移调度。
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

// 中文注释：是什么：初始化数据库和基础设置；为什么：首次部署需要创建库、执行迁移并补齐设置表；用处：initialize_database 命令；目的：让 domain 不直接处理数据库创建流程。
export async function ensureDatabase(config, migrations = []) {
  let serverConn
  let conn
  try {
    serverConn = await createMysqlConnection(config, false)
    await serverConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.database.trim()}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    )

    conn = await createMysqlConnection(config)
    await runSchemaMigrations(conn, migrations)
    const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
    await saveSettingsToDb(conn, settings)
  } finally {
    await serverConn?.end()
    await conn?.end()
  }
}

// 中文注释：是什么：打开已迁移的配置连接；为什么：业务命令只需要可用连接，不应重复配置和迁移样板代码；用处：withConfiguredConn 包装；目的：集中连接生命周期。
export async function withMigratedConnection(migrations, handler) {
  const config = await readDbConfig()
  let conn
  try {
    conn = await createMysqlConnection(config)
    await runSchemaMigrations(conn, migrations)
    return await handler(conn)
  } finally {
    await conn?.end()
  }
}
