import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { createDatabaseConnection, createDatabasePool, createMysqlConnection } from './connection.mjs'
import { DEFAULT_SETTINGS, loadSettings, seedMissingSettings } from './settings.mjs'
import { assertTriggerPrivileges, ensureMaterialCatalog } from '../runtime/material-catalog-totals.mjs'
import { readDbConfig } from './config.mjs'

const SCHEMA_MIGRATION_LOCK_TIMEOUT_SECONDS = 30
const SCHEMA_MIGRATION_METADATA_MISMATCH = 'SCHEMA_MIGRATION_METADATA_MISMATCH'
const connectionScope = new AsyncLocalStorage()
let activePoolEntry = null

export async function ensureSchemaMigrationsTable(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INT UNSIGNED NOT NULL,
      name VARCHAR(120) NOT NULL,
      fingerprint VARCHAR(120) NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `)

  const [columnRows] = conn.driver === 'sqlite'
    ? await conn.query('PRAGMA table_info(schema_migrations)')
    : await conn.execute(`
        SELECT COLUMN_NAME AS column_name
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
      `, ['schema_migrations'])
  const columns = new Set(columnRows.map((row) => `${row.column_name ?? row.name ?? ''}`.toLowerCase()))
  // 中文注释：旧部署没有指纹列，首次升级只补元数据，不重跑已经完成的业务迁移。
  if (!columns.has('fingerprint')) {
    await conn.query('ALTER TABLE schema_migrations ADD COLUMN fingerprint VARCHAR(120) NULL')
  }
}

export async function runSchemaMigrations(conn, migrations = [], { verifyCatalog = false } = {}) {
  validateSchemaMigrationPlan(migrations)
  await withSchemaMigrationLock(conn, async () => {
    await runSchemaMigrationsUnlocked(conn, migrations)
    if (conn.driver === 'mysql' && migrations.some((entry) => entry.name === 'repair_material_fulltext_writes')) {
      await ensureMaterialCatalog(conn, verifyCatalog, migrations.find((entry) => entry.name === 'material_page_full_text_search')?.up)
    }
  })
}

async function runSchemaMigrationsUnlocked(conn, migrations = []) {
  await ensureSchemaMigrationsTable(conn)
  const [rows] = await conn.query('SELECT version, name, fingerprint FROM schema_migrations ORDER BY version')
  const migrationByVersion = new Map(migrations.map((migration) => [migration.version, migration]))
  const appliedVersions = new Set()

  for (const row of rows) {
    const version = Number(row.version)
    const migration = migrationByVersion.get(version)
    if (!migration) {
      throw migrationMetadataMismatch(`数据库包含当前程序无法识别的迁移版本 ${version}`)
    }
    if (`${row.name}` !== migration.name) {
      throw migrationMetadataMismatch(
        `版本 ${version} 的名称不一致（数据库：${row.name}，程序：${migration.name}）`,
      )
    }
    const appliedFingerprint = `${row.fingerprint ?? ''}`.trim()
    if (appliedFingerprint && appliedFingerprint !== migration.fingerprint) {
      throw migrationMetadataMismatch(
        `版本 ${version} 的指纹不一致（数据库：${appliedFingerprint}，程序：${migration.fingerprint}）`,
      )
    }
    if (!appliedFingerprint) {
      await conn.execute(
        "UPDATE schema_migrations SET fingerprint = ? WHERE version = ? AND COALESCE(fingerprint, '') = ''",
        [migration.fingerprint, version],
      )
    }
    appliedVersions.add(version)
  }

  // MySQL DDL 隐式提交，权限检查必须早于第一条可能移除旧触发器的语句。
  if (conn.driver === 'mysql' && migrations.some((entry) => !appliedVersions.has(entry.version)
    && ['random_stats_group_rounds', 'material_page_full_text_search', 'transactional_material_catalog_totals', 'repair_material_fulltext_writes'].includes(entry.name))) {
    await assertTriggerPrivileges(conn)
  }
  for (const migration of migrations) {
    if (appliedVersions.has(migration.version)) continue
    // 旧备份可能只保留了搜索迁移登记。93 需要先有投影表才能建立全文索引。
    if (conn.driver === 'mysql' && migration.name === 'repair_material_fulltext_writes') {
      const [tables] = await conn.query(`SELECT 1 FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name = 'material_page_search_projection'`)
      if (!tables.length) await migrations.find((entry) => entry.name === 'material_page_full_text_search').up(conn)
    }
    try {
      await migration.up(conn)
    } catch (error) {
      if (typeof migration.compatibilityUp !== 'function' || !isSchemaCompatibilityError(error)) throw error
      // 已发布迁移保持原实现；仅在旧数据库方言拒绝原 SQL 时执行等价兼容路径。
      await migration.compatibilityUp(conn)
    }
    await conn.execute(
      'INSERT INTO schema_migrations (version, name, fingerprint) VALUES (?, ?, ?)',
      [migration.version, migration.name, migration.fingerprint],
    )
  }
}

export function isSchemaCompatibilityError(error) {
  const code = `${error?.code ?? ''}`
  if (new Set([
    'ER_BAD_FIELD_ERROR',
    'ER_DUP_FIELDNAME',
    'ER_DUP_KEYNAME',
    'ER_NO_SUCH_TABLE',
    'ER_PARSE_ERROR',
    'ER_SYNTAX_ERROR',
  ]).has(code)) return true
  return /syntax error|duplicate column|duplicate key|already exists|no such table|no such column|doesn't exist|unknown column/i
    .test(`${error?.message ?? ''}`)
}

export function validateSchemaMigrationPlan(migrations = []) {
  const fingerprints = new Set()
  let previousVersion = 0
  for (const migration of migrations) {
    if (!Number.isSafeInteger(migration?.version) || migration.version <= 0) {
      throw migrationMetadataMismatch('迁移版本必须是正整数')
    }
    if (migration.version <= previousVersion) {
      throw migrationMetadataMismatch(`迁移版本必须严格递增，发现版本 ${migration.version}`)
    }
    if (typeof migration.name !== 'string' || !migration.name.trim() || migration.name.length > 120) {
      throw migrationMetadataMismatch(`版本 ${migration.version} 缺少有效名称`)
    }
    if (
      typeof migration.fingerprint !== 'string'
      || !migration.fingerprint.trim()
      || migration.fingerprint.length > 120
    ) {
      throw migrationMetadataMismatch(`版本 ${migration.version} 缺少有效指纹`)
    }
    if (typeof migration.up !== 'function') {
      throw migrationMetadataMismatch(`版本 ${migration.version} 缺少 up 实现`)
    }
    if (
      typeof migration.implementationHash !== 'string'
      || !/^[a-f0-9]{64}$/.test(migration.implementationHash)
    ) {
      throw migrationMetadataMismatch(`版本 ${migration.version} 缺少有效实现哈希`)
    }
    if (migration.compatibilityUp !== undefined && (
      typeof migration.compatibilityUp !== 'function'
      || typeof migration.compatibilityHash !== 'string'
      || !/^[a-f0-9]{64}$/.test(migration.compatibilityHash)
    )) {
      throw migrationMetadataMismatch(`版本 ${migration.version} 缺少有效兼容实现哈希`)
    }
    if (fingerprints.has(migration.fingerprint)) {
      throw migrationMetadataMismatch(`迁移指纹重复：${migration.fingerprint}`)
    }
    fingerprints.add(migration.fingerprint)
    previousVersion = migration.version
  }
}

// 中文注释：仅在原始 Node 源码门禁中调用；打包器会重写函数源码，业务运行时不可据此拒绝启动。
export function validateSchemaMigrationImplementations(migrations = []) {
  validateSchemaMigrationPlan(migrations)
  for (const migration of migrations) {
    const actualHash = migrationImplementationHash(migration.up, migration.implementationDependencies)
    if (migration.implementationHash !== actualHash) {
      throw migrationMetadataMismatch(`版本 ${migration.version} 的实现哈希不一致`)
    }
    if (typeof migration.compatibilityUp === 'function') {
      const compatibilityHash = migrationImplementationHash(migration.compatibilityUp)
      if (migration.compatibilityHash !== compatibilityHash) {
        throw migrationMetadataMismatch(`版本 ${migration.version} 的兼容实现哈希不一致`)
      }
    }
  }
}

export function migrationImplementationHash(up, dependencies = []) {
  const dependencySources = Array.isArray(dependencies) ? dependencies : []
  const source = [...dependencySources, up]
    .map((dependency) => typeof dependency === 'function' ? dependency.toString() : `${dependency ?? ''}`)
    // 中文注释：统一源码换行，避免 Windows CRLF 检出让已冻结迁移产生不同哈希。
    .map((dependency) => dependency.replace(/\r\n?/g, '\n'))
    .join('\n/* migration-dependency */\n')
  return createHash('sha256').update(source).digest('hex')
}

function migrationMetadataMismatch(message) {
  const error = new Error(`数据库迁移元数据不一致：${message}`)
  error.code = SCHEMA_MIGRATION_METADATA_MISMATCH
  return error
}

export async function withSchemaMigrationLock(conn, task) {
  if (conn.driver === 'sqlite') {
    await conn.beginTransaction()
    try {
      const result = await task()
      await conn.commit()
      return result
    } catch (error) {
      await conn.rollback().catch(() => undefined)
      throw error
    }
  }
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
    // 中文注释：建池路径只为缺失键补默认值，不再每次全量回写 25 个键（写放大 + WAL 膨胀）。
    const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
    await seedMissingSettings(conn, settings)
  } finally {
    await serverConn?.end()
    await conn?.end()
  }
}

export async function withMigratedConnection(migrations, handler, options = {}) {
  const config = await readDbConfig()
  const entry = poolEntryFor(config, migrations)
  const scoped = connectionScope.getStore()
  // 中文注释：业务命令刷新完整数据时会嵌套访问数据库，复用当前租约可避免连接池被并发请求互相占满。
  if (scoped?.active && scoped.entry === entry && (options.readOnly || !scoped.readOnly)) return handler(scoped.conn)

  let conn
  let scope
  let transactionActive = false
  let destroyed = false
  entry.leases += 1
  try {
    await entry.ready
    const leasedConn = await (options.readOnly && entry.pool.getReadConnection
      ? entry.pool.getReadConnection()
      : entry.pool.getConnection())
    // 租约包装器每次重建，不修改池化连接本身，避免重复包装事务方法。
    conn = {
      driver: leasedConn.driver,
      databasePath: leasedConn.databasePath,
      query: (...args) => leasedConn.query(...args),
      execute: (...args) => leasedConn.execute(...args),
      async beginTransaction(...args) {
        const result = await leasedConn.beginTransaction(...args)
        transactionActive = true
        return result
      },
      async commit(...args) {
        const result = await leasedConn.commit(...args)
        transactionActive = false
        return result
      },
      async rollback(...args) {
        const result = await leasedConn.rollback(...args)
        transactionActive = false
        return result
      },
      release: () => leasedConn.release(),
      destroy() {
        destroyed = true
        leasedConn.destroy?.()
      },
    }
    scope = { active: true, conn, entry, readOnly: options.readOnly === true && conn.driver === 'sqlite' }
    return await connectionScope.run(scope, () => handler(conn))
  } finally {
    if (scope) scope.active = false
    if (conn && !destroyed) {
      if (transactionActive) await conn.rollback().catch(() => undefined)
      conn.release()
    }
    entry.leases -= 1
    closeRetiredPool(entry)
  }
}

export async function withMigratedReadConnection(migrations, handler) {
  return withMigratedConnection(migrations, handler, { readOnly: true })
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
