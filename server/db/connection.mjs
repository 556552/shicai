import mysql from 'mysql2/promise'
import { errorMessage } from '../utils/errors.mjs'
import { DB_POOL_CONNECTION_LIMIT, readDbConfig, validateDbConfig } from './config.mjs'
import { createSqliteConnection, createSqlitePool, createSqliteWorkerConnection } from './sqlite.mjs'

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
  }
}

export async function createMysqlConnection(config, includeDatabase = true) {
  return mysql.createConnection(mysqlConnectionOptions(config, includeDatabase))
}

export function createMysqlPool(config) {
  return mysql.createPool({
    ...mysqlConnectionOptions(config),
    waitForConnections: true,
    connectionLimit: DB_POOL_CONNECTION_LIMIT,
    queueLimit: 0,
    enableKeepAlive: true,
  })
}

export async function createDatabaseConnection(config, includeDatabase = true) {
  validateDbConfig(config)
  return config.driver === 'sqlite'
    ? createSqliteWorkerConnection(config)
    : createMysqlConnection(config, includeDatabase)
}

export function createDatabasePool(config) {
  validateDbConfig(config)
  return config.driver === 'sqlite' ? createSqlitePool(config) : createMysqlPool(config)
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
