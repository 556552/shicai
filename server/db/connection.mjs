import mysql from 'mysql2/promise'
import { errorMessage } from '../utils/errors.mjs'
import { DB_POOL_CONNECTION_LIMIT, readDbConfig, validateDbConfig } from './config.mjs'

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

export async function testMysqlConnection(config) {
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
    conn = await createMysqlConnection(resolvedConfig)
    await conn.query('SELECT 1')
    return {
      ok: true,
      latencyMs: Date.now() - started,
      host: resolvedConfig.host,
      database: resolvedConfig.database,
    }
  } catch (error) {
    return {
      ok: false,
      message: errorMessage(error),
      host: resolvedConfig.host,
      database: resolvedConfig.database,
    }
  } finally {
    await conn?.end()
  }
}
