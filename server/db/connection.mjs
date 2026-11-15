import mysql from 'mysql2/promise'
import { errorMessage } from '../utils/errors.mjs'
import { limitPoolAcquisition } from './pool-admission.mjs'
import { instrumentDatabaseConnection, instrumentDatabasePool, measureDatabaseOperation } from './request-metrics.mjs'
import {
  DB_ACQUIRE_TIMEOUT_MS,
  DB_CONNECT_TIMEOUT_MS,
  DB_DEPLOYMENT_INSTANCE_COUNT,
  DB_POOL_EFFECTIVE_CONNECTION_LIMIT,
  DB_POOL_IDLE_TIMEOUT_MS,
  DB_POOL_MAX_IDLE,
  DB_POOL_CONNECTION_LIMIT,
  DB_POOL_QUEUE_LIMIT,
  DB_POOL_RESERVED_CONNECTIONS,
  DB_QUERY_TIMEOUT_MS,
  DB_SERVER_MAX_CONNECTIONS,
  SQLITE_CACHE_KIB,
  SQLITE_MMAP_BYTES,
  SQLITE_READ_POOL_CONNECTION_LIMIT,
  SQLITE_WRITE_POOL_CONNECTION_LIMIT,
  readDbConfig,
  validateDbConfig,
} from './config.mjs'
import { createSqliteConnection, createSqlitePool, createSqliteWorkerConnection } from './sqlite.mjs'

const MYSQL_HIERARCHY_READY = Symbol('mysql-hierarchy-ready')

/** 会话级设置不修改数据库全局配置；有限 ID 去重终止树遍历，查询仍受现有超时保护。 */
async function prepareMysqlHierarchy(conn) {
  const physical = conn.connection ?? conn
  if (!physical[MYSQL_HIERARCHY_READY]) {
    await conn.query('SET SESSION cte_max_recursion_depth = 4294967295')
    physical[MYSQL_HIERARCHY_READY] = true
  }
  return conn
}

const MYSQL_TIMEOUT_WRAPPED = Symbol('mysql-timeout-wrapped')

function mysqlStatementWithTimeout(statement) {
  if (typeof statement === 'string') return { sql: statement, timeout: DB_QUERY_TIMEOUT_MS }
  return statement && typeof statement === 'object'
    ? { ...statement, timeout: statement.timeout ?? DB_QUERY_TIMEOUT_MS }
    : statement
}

function withMysqlCommandTimeouts(conn) {
  if (!conn) return conn
  // 中文注释：运行时 SQL 兼容分支依赖统一的驱动标识，mysql2 原生连接不会自行提供该字段。
  if (!conn.driver) Object.defineProperty(conn, 'driver', { value: 'mysql' })
  if (conn[MYSQL_TIMEOUT_WRAPPED]) return conn
  const query = conn.query.bind(conn)
  const execute = conn.execute.bind(conn)
  const pending = new Set()
  let timeoutError
  const call = (command, statement, values) => {
    if (timeoutError) return Promise.reject(timeoutError)
    return new Promise((resolve, reject) => {
      pending.add(reject)
      const fail = (error) => {
        if (!pending.delete(reject)) return
        if (error?.code === 'PROTOCOL_SEQUENCE_TIMEOUT') {
          // 销毁不会立即结算驱动中尚未派发的 SQL；同一租约的并发调用必须一起结束等待。
          timeoutError = error
          for (const rejectPending of pending) rejectPending(error)
          pending.clear()
          try { conn.destroy() } catch { /* 清理失败不能覆盖原始 SQL 超时。 */ }
        }
        reject(error)
      }
      try {
        command(mysqlStatementWithTimeout(statement), values).then((result) => {
          if (pending.delete(reject)) resolve(result)
        }, fail)
      } catch (error) { fail(error) }
    })
  }
  conn.query = (statement, values) => call(query, statement, values)
  conn.execute = (statement, values) => call(execute, statement, values)
  Object.defineProperty(conn, MYSQL_TIMEOUT_WRAPPED, { value: true })
  return conn
}

function mysqlConnectionOptions(config, includeDatabase = true) {
  validateDbConfig(config)
  return {
    host: config.host.trim(),
    port: Number(config.port),
    user: config.user.trim(),
    password: config.password || undefined,
    database: includeDatabase ? config.database.trim() : undefined,
    charset: 'utf8mb4',
    dateStrings: true,
    connectTimeout: DB_CONNECT_TIMEOUT_MS,
  }
}

export async function createMysqlConnection(config, includeDatabase = true) {
  const options = mysqlConnectionOptions(config, includeDatabase)
  const connection = await measureDatabaseOperation('acquire', () => mysql.createConnection(options))
  try { return instrumentDatabaseConnection(await prepareMysqlHierarchy(withMysqlCommandTimeouts(connection))) }
  catch (error) {
    try { connection.destroy() } catch { /* 清理失败不能覆盖初始化错误。 */ }
    throw error
  }
}

export function createMysqlPool(config) {
  if (DB_POOL_EFFECTIVE_CONNECTION_LIMIT < DB_POOL_CONNECTION_LIMIT) {
    console.warn(
      `[database-pool] MySQL 连接池按部署预算从 ${DB_POOL_CONNECTION_LIMIT} 调整为 ${DB_POOL_EFFECTIVE_CONNECTION_LIMIT}`
      + `（实例 ${DB_DEPLOYMENT_INSTANCE_COUNT}，服务端 ${DB_SERVER_MAX_CONNECTIONS}，预留 ${DB_POOL_RESERVED_CONNECTIONS}）`,
    )
  }
  const pool = limitPoolAcquisition(mysql.createPool({
    ...mysqlConnectionOptions(config),
    waitForConnections: false,
    connectionLimit: DB_POOL_EFFECTIVE_CONNECTION_LIMIT,
    maxIdle: Math.min(DB_POOL_MAX_IDLE, DB_POOL_EFFECTIVE_CONNECTION_LIMIT),
    idleTimeout: DB_POOL_IDLE_TIMEOUT_MS,
    queueLimit: DB_POOL_QUEUE_LIMIT,
    enableKeepAlive: true,
  }), { connectionLimit: DB_POOL_EFFECTIVE_CONNECTION_LIMIT, queueLimit: DB_POOL_QUEUE_LIMIT, acquireTimeoutMs: DB_ACQUIRE_TIMEOUT_MS })
  const originalGetConnection = pool.getConnection.bind(pool)
  pool.getConnection = async () => {
    const conn = withMysqlCommandTimeouts(await originalGetConnection())
    try { return await prepareMysqlHierarchy(conn) }
    catch (error) {
      try { conn.destroy() } catch { /* 清理失败不能覆盖初始化错误。 */ }
      throw error
    }
  }
  pool.getReadConnection = pool.getConnection
  return instrumentDatabasePool(pool)
}

export async function createDatabaseConnection(config, includeDatabase = true) {
  validateDbConfig(config)
  return config.driver === 'sqlite'
    ? instrumentDatabaseConnection(await measureDatabaseOperation('acquire', () => createSqliteWorkerConnection({
        ...config,
        cacheKiB: SQLITE_CACHE_KIB,
        mmapBytes: SQLITE_MMAP_BYTES,
        queryTimeoutMs: DB_QUERY_TIMEOUT_MS,
      })))
    : createMysqlConnection(config, includeDatabase)
}

export function createDatabasePool(config) {
  validateDbConfig(config)
  return config.driver === 'sqlite'
      ? instrumentDatabasePool(createSqlitePool(config, {
        acquireTimeoutMs: DB_ACQUIRE_TIMEOUT_MS,
        cacheKiB: SQLITE_CACHE_KIB,
        mmapBytes: SQLITE_MMAP_BYTES,
        queueLimit: DB_POOL_QUEUE_LIMIT,
        queryTimeoutMs: DB_QUERY_TIMEOUT_MS,
        readConnectionLimit: SQLITE_READ_POOL_CONNECTION_LIMIT,
        writeConnectionLimit: SQLITE_WRITE_POOL_CONNECTION_LIMIT,
      }))
    : createMysqlPool(config)
}

export async function testMysqlConnection(config) {
  validateDbConfig(config)
  if (config.driver === 'sqlite') {
    const started = Date.now()
    const conn = await createSqliteConnection(config)
    try {
      await conn.query('SELECT 1 AS ok')
      return `SQLite 本地数据库可用（${Date.now() - started}ms）`
    } finally {
      await conn.end()
    }
  }
  let conn
  try {
    conn = await createMysqlConnection(config, false)
    await conn.query('SELECT 1')
    const [rows] = await conn.execute(
      'SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?',
      [config.database.trim()],
    )
    return rows.length ? '连接成功，数据库已存在' : '连接成功，数据库尚未初始化'
  } finally {
    await conn?.end()
  }
}

export async function databaseHealth(config = null) {
  const resolvedConfig = config ?? await readDbConfig()
  let conn
  try {
    const started = Date.now()
    conn = await createDatabaseConnection(resolvedConfig)
    await conn.query('SELECT 1')
    return {
      ok: true,
      latencyMs: Date.now() - started,
      driver: resolvedConfig.driver,
      host: resolvedConfig.driver === 'mysql' ? resolvedConfig.host : 'local',
      database: resolvedConfig.driver === 'mysql' ? resolvedConfig.database : resolvedConfig.path,
    }
  } catch (error) {
    return {
      ok: false,
      message: errorMessage(error),
      driver: resolvedConfig.driver,
      host: resolvedConfig.driver === 'mysql' ? resolvedConfig.host : 'local',
      database: resolvedConfig.driver === 'mysql' ? resolvedConfig.database : resolvedConfig.path,
    }
  } finally {
    await conn?.end()
  }
}
