import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_DB_CONFIG, defaultDbConfig, validateDbConfig } from '../server/db/config.mjs'
import { createSqliteConnection } from '../server/db/sqlite.mjs'
import { ensureDatabase } from '../server/runtime/schema.mjs'

const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-sqlite-'))
const databasePath = path.join(directory, 'local.sqlite3')
const config = defaultDbConfig({ driver: 'sqlite', path: databasePath })

try {
  assert.equal(DEFAULT_DB_CONFIG.driver, 'sqlite')
  validateDbConfig(config)
  await ensureDatabase(config)

  const connection = await createSqliteConnection(config)
  try {
    await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['SQLite 契约验证'])
    const [rows] = await connection.query('SELECT name FROM material_groups WHERE name = ?', ['SQLite 契约验证'])
    assert.equal(rows[0]?.name, 'SQLite 契约验证')
    const [escapedLike] = await connection.query("SELECT 'a_b' LIKE ? ESCAPE '\\\\' AS matched", ['a\\_b'])
    assert.equal(Number(escapedLike[0]?.matched), 1, 'SQLite 应兼容 MySQL 搜索转义符')
    const [migrations] = await connection.query('SELECT COUNT(*) AS count FROM schema_migrations')
    assert.ok(Number(migrations[0]?.count) > 0)
  } finally {
    await connection.end()
  }
  const previousDriver = process.env.DB_DRIVER
  const previousPath = process.env.SQLITE_PATH
  process.env.DB_DRIVER = 'sqlite'
  process.env.SQLITE_PATH = databasePath
  try {
    const { appData } = await import('../server/runtime/app-data.mjs')
    const data = await appData(null)
    assert.deepEqual(data.status, { ok: true, message: 'SQLite 已连接' })
    assert.equal(data.dbConfig.driver, 'sqlite')
  } finally {
    if (previousDriver === undefined) delete process.env.DB_DRIVER
    else process.env.DB_DRIVER = previousDriver
    if (previousPath === undefined) delete process.env.SQLITE_PATH
    else process.env.SQLITE_PATH = previousPath
  }
  console.log(`SQLite 本地默认契约通过：${databasePath}`)
} finally {
  await rm(directory, { recursive: true, force: true })
}
