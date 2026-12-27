import { DatabaseSync } from 'node:sqlite'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

// 设置 MYSQL_TEST_PORT 时在专用临时 MySQL 库验证相同用例，绝不连接产品数据集。
export async function openDatabase(port) {
  if (!port) {
    const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    return { conn, close: () => conn.end() }
  }
  const database = `shicai_backup_test_${process.pid}_${Date.now()}`
  const config = {
    driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(port),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database,
  }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    return { conn, close: async () => {
      await conn.end()
      await admin.query(`DROP DATABASE ${database}`)
      await admin.end()
    } }
  } catch (error) {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS ${database}`)
    await admin.end()
    throw error
  }
}