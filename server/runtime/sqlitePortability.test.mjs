import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'

function restoreUnsupportedSqlMode(previousMode) {
  if (previousMode === undefined) delete process.env.SQLITE_UNSUPPORTED_SQL
  else process.env.SQLITE_UNSUPPORTED_SQL = previousMode
}

test('SQLite 默认拒绝无法翻译的多表更新', async () => {
  const previousMode = process.env.SQLITE_UNSUPPORTED_SQL
  delete process.env.SQLITE_UNSUPPORTED_SQL
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await assert.rejects(
      connection.execute(`
        UPDATE memory_plans p
        INNER JOIN generation_history h ON h.id = p.history_id
        SET p.note = '不应执行'
        WHERE p.id = 1
      `),
      (error) => error?.code === 'SQLITE_UNSUPPORTED_SQL' && error?.sqliteSql?.includes('INNER JOIN'),
    )
  } finally {
    await connection.end()
    restoreUnsupportedSqlMode(previousMode)
  }
})

test('SQLite 可显式切换为多表更新告警模式', async () => {
  const previousMode = process.env.SQLITE_UNSUPPORTED_SQL
  const originalWarn = console.warn
  const warnings = []
  process.env.SQLITE_UNSUPPORTED_SQL = 'warn'
  console.warn = (...args) => warnings.push(args.join(' '))
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    const [result] = await connection.execute(`
      UPDATE memory_plans p
      INNER JOIN generation_history h ON h.id = p.history_id
      SET p.note = '仅用于兼容排查'
    `)
    assert.equal(result.affectedRows, 0)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /SQLite 已跳过/)
  } finally {
    await connection.end()
    console.warn = originalWarn
    restoreUnsupportedSqlMode(previousMode)
  }
})

test('SQLite 重复补列通过表元数据保持幂等', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await connection.query('CREATE TABLE migration_probe (id INTEGER PRIMARY KEY)')
    await connection.query('ALTER TABLE migration_probe ADD COLUMN note TEXT NULL')
    const [result] = await connection.query('ALTER TABLE migration_probe ADD COLUMN note TEXT NULL')
    const [columns] = await connection.query('PRAGMA table_info(migration_probe)')

    assert.equal(result.affectedRows, 0)
    assert.equal(columns.filter((column) => column.name === 'note').length, 1)
  } finally {
    await connection.end()
  }
})
