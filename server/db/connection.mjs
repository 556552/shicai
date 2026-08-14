import mysql from 'mysql2/promise'
import { errorMessage } from '../utils/errors.mjs'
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
  conn.query = (statement, values) => query(mysqlStatementWithTimeout(statement), values)
  conn.execute = (statement, values) => execute(mysqlStatementWithTimeout(statement), values)
  Object.defineProperty(conn, MYSQL_TIMEOUT_WRAPPED, { value: true })
  return conn
}

function acquireMysqlConnection(originalGetConnection) {
  let expired = false
  const pending = originalGetConnection()
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      expired = true
      const error = new Error(`数据库连接池等待超过 ${DB_ACQUIRE_TIMEOUT_MS}ms`)
      error.code = 'DB_CONNECTION_ACQUIRE_TIMEOUT'
      reject(error)
    }, DB_ACQUIRE_TIMEOUT_MS)
    timeoutId.unref?.()
    pending.then((conn) => {
      clearTimeout(timeoutId)
      if (expired) {
        conn.release()
        return
      }
      resolve(withMysqlCommandTimeouts(conn))
    }, (error) => {
      clearTimeout(timeoutId)
      if (!expired) {
        if (!error?.code && /queue limit/i.test(`${error?.message ?? error}`)) {
          error.code = 'DB_CONNECTION_QUEUE_FULL'
        }
        reject(error)
      }
    })
  })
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
  return withMysqlCommandTimeouts(await mysql.createConnection(mysqlConnectionOptions(config, includeDatabase)))
}

export function createMysqlPool(config) {
  if (DB_POOL_EFFECTIVE_CONNECTION_LIMIT < DB_POOL_CONNECTION_LIMIT) {
    console.warn(
      `[database-pool] MySQL 连接池按部署预算从 ${DB_POOL_CONNECTION_LIMIT} 调整为 ${DB_POOL_EFFECTIVE_CONNECTION_LIMIT}`
      + `（实例 ${DB_DEPLOYMENT_INSTANCE_COUNT}，服务端 ${DB_SERVER_MAX_CONNECTIONS}，预留 ${DB_POOL_RESERVED_CONNECTIONS}）`,
    )
  }
  const pool = mysql.createPool({
    ...mysqlConnectionOptions(config),
    waitForConnections: true,
    connectionLimit: DB_POOL_EFFECTIVE_CONNECTION_LIMIT,
    maxIdle: Math.min(DB_POOL_MAX_IDLE, DB_POOL_EFFECTIVE_CONNECTION_LIMIT),
    idleTimeout: DB_POOL_IDLE_TIMEOUT_MS,
    queueLimit: DB_POOL_QUEUE_LIMIT,
    enableKeepAlive: true,
  })
  const originalGetConnection = pool.getConnection.bind(pool)
  pool.getConnection = () => acquireMysqlConnection(originalGetConnection)
  pool.getReadConnection = pool.getConnection
  return pool
}

export async function createDatabaseConnection(config, includeDatabase = true) {
  validateDbConfig(config)
  return config.driver === 'sqlite'
    ? createSqliteWorkerConnection({
        ...config,
        cacheKiB: SQLITE_CACHE_KIB,
        mmapBytes: SQLITE_MMAP_BYTES,
        queryTimeoutMs: DB_QUERY_TIMEOUT_MS,
      })
    : createMysqlConnection(config, includeDatabase)
}

export function createDatabasePool(config) {
  validateDbConfig(config)
  return config.driver === 'sqlite'
      ? createSqlitePool(config, {
        acquireTimeoutMs: DB_ACQUIRE_TIMEOUT_MS,
        cacheKiB: SQLITE_CACHE_KIB,
        mmapBytes: SQLITE_MMAP_BYTES,
        queueLimit: DB_POOL_QUEUE_LIMIT,
        queryTimeoutMs: DB_QUERY_TIMEOUT_MS,
        readConnectionLimit: SQLITE_READ_POOL_CONNECTION_LIMIT,
        writeConnectionLimit: SQLITE_WRITE_POOL_CONNECTION_LIMIT,
      })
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
