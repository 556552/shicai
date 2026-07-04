import mysql from 'mysql2/promise'
import { errorMessage } from '../utils/errors.mjs'
import { readDbConfig, validateDbConfig } from './config.mjs'

// 中文注释：是什么：创建 MySQL 连接；为什么：连接参数和 mysql2 选项应统一；用处：运行迁移、命令执行和健康检查；目的：让业务层不直接依赖 mysql2 初始化细节。
export async function createMysqlConnection(config, includeDatabase = true) {
  validateDbConfig(config)
  return mysql.createConnection({
    host: config.host.trim(),
    port: Number(config.port),
    user: config.user.trim(),
    password: config.password || undefined,
    database: includeDatabase ? config.database.trim() : undefined,
    charset: 'utf8mb4',
    dateStrings: true,
  })
}

// 中文注释：是什么：测试 MySQL 服务和目标库是否可达；为什么：配置界面需要区分连接成功和数据库尚未初始化；用处：test_connection 命令；目的：复用统一连接创建逻辑。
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

// 中文注释：是什么：数据库健康检查；为什么：运维接口需要连接延迟和目标库状态；用处：ops status；目的：让监控逻辑不直接读取配置或创建连接。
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
