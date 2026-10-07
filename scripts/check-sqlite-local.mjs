import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_DB_CONFIG, defaultDbConfig, validateDbConfig } from '../server/db/config.mjs'
import { createSqliteConnection } from '../server/db/sqlite.mjs'
import { validateSchemaMigrationImplementations } from '../server/db/migrations.mjs'
import { createAccessRepository } from '../server/domain/access.repository.mjs'
import { createMemoryRepository } from '../server/domain/memory.repository.mjs'
import { historyLikePattern } from '../server/runtime/history-helpers.mjs'
import { ensureDatabase, SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)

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
    const [rootCategory] = await connection.execute(
      'INSERT INTO material_categories (name, parent_id, sort_order) VALUES (?, NULL, 0)',
      ['同名分类'],
    )
    const [childCategory] = await connection.execute(
      'INSERT INTO material_categories (name, parent_id, sort_order) VALUES (?, ?, 0)',
      ['同名分类', rootCategory.insertId],
    )
    await connection.execute(
      'UPDATE material_groups SET category_id = ? WHERE name = ?',
      [childCategory.insertId, 'SQLite 契约验证'],
    )
    const [[nestedGroup]] = await connection.query(
      'SELECT c.parent_id FROM material_groups g INNER JOIN material_categories c ON c.id = g.category_id WHERE g.name = ?',
      ['SQLite 契约验证'],
    )
    assert.equal(Number(nestedGroup?.parent_id), Number(rootCategory.insertId))
    const [escapedLike] = await connection.query("SELECT 'a_b' LIKE ? ESCAPE '\\\\' AS matched", ['a\\_b'])
    assert.equal(Number(escapedLike[0]?.matched), 1, 'SQLite 应兼容 MySQL 搜索转义符')
    const [itemResult] = await connection.execute(
      "INSERT INTO material_items (group_id, title, value) VALUES ((SELECT id FROM material_groups WHERE name = ?), ?, ?)",
      ['SQLite 契约验证', 'a_b', 'SQLite 记忆契约素材'],
    )
    const [historyResult] = await connection.execute(
      `INSERT INTO generation_history
         (group_id, count_requested, allow_repeat, output_format, include_index, result, result_payload)
       VALUES ((SELECT id FROM material_groups WHERE name = ?), 1, 0, 'line', 0, ?, ?)`,
      ['SQLite 契约验证', 'SQLite 记忆契约结果', JSON.stringify({ sequence: [Number(itemResult.insertId)] })],
    )
    const [planResult] = await connection.execute(
      `INSERT INTO memory_plans
         (history_id, state, difficulty, stability_days, review_count, lapse_count)
       VALUES (?, 'relearning', 8, 10, 8, 6)`,
      [historyResult.insertId],
    )
    const [reviewResult] = await connection.execute(
      `INSERT INTO memory_reviews
         (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
       VALUES (?, ?, 1, 60, '1 小时', CURRENT_TIMESTAMP)`,
      [planResult.insertId, historyResult.insertId],
    )
    const withConfiguredConn = (callback) => callback(connection)
    const memoryRepository = createMemoryRepository({
      appData: async () => ({}),
      withConfiguredConn,
    })
    await memoryRepository.update_memory_plan_note({ planId: planResult.insertId, note: 'SQLite 备注' })
    const [[notedPlan]] = await connection.query('SELECT note FROM memory_plans WHERE id = ?', [planResult.insertId])
    assert.equal(notedPlan?.note, 'SQLite 备注')

    const postponeStartedAt = Date.now()
    await memoryRepository.batch_handle_memory_leeches({ action: 'postpone' })
    const [[postponedReview]] = await connection.query(
      'SELECT status, postponed_until FROM memory_reviews WHERE id = ?',
      [reviewResult.insertId],
    )
    assert.equal(postponedReview?.status, 'postponed')
    const postponedAt = Date.parse(`${postponedReview?.postponed_until}`.replace(' ', 'T') + 'Z')
    assert.ok(postponedAt >= postponeStartedAt + 23 * 60 * 60 * 1000)
    assert.ok(postponedAt <= postponeStartedAt + 25 * 60 * 60 * 1000)

    await memoryRepository.adjust_memory_weights({})
    const [[adjustedPlan]] = await connection.query(
      'SELECT difficulty, stability_days FROM memory_plans WHERE id = ?',
      [planResult.insertId],
    )
    assert.ok(Math.abs(Number(adjustedPlan?.difficulty) - 8.72) < 0.001)
    assert.ok(Math.abs(Number(adjustedPlan?.stability_days) - 8.5) < 0.001)
    const [[boostedItem]] = await connection.query('SELECT weight FROM material_items WHERE id = ?', [itemResult.insertId])
    assert.ok(Math.abs(Number(boostedItem?.weight) - 1.25) < 0.001)

    await memoryRepository.batch_handle_memory_leeches({ action: 'reset' })
    const [[resetPlan]] = await connection.query(
      'SELECT state, difficulty, stability_days, lapse_count FROM memory_plans WHERE id = ?',
      [planResult.insertId],
    )
    assert.equal(resetPlan?.state, 'review')
    assert.equal(Number(resetPlan?.difficulty), 5.5)
    assert.equal(Number(resetPlan?.stability_days), 8.5)
    assert.equal(Number(resetPlan?.lapse_count), 0)

    const accessRepository = createAccessRepository({ historyLikePattern, withConfiguredConn })
    const searchResult = await accessRepository.global_search({ query: 'kind:material a_b', limit: 8 })
    const materialGroup = searchResult.groups.find((group) => group.kind === 'material')
    assert.equal(materialGroup?.items[0]?.targetId, Number(itemResult.insertId))

    await assert.rejects(
      connection.execute(
        `UPDATE memory_plans p
         INNER JOIN generation_history h ON h.id = p.history_id
         SET p.note = '不应执行'`,
      ),
      (error) => error?.code === 'SQLITE_UNSUPPORTED_SQL',
    )
    await connection.execute(
      `INSERT INTO app_settings (setting_key, setting_value) VALUES ('generation_source_scope', ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [JSON.stringify({ kind: 'category', categoryId: Number(rootCategory.insertId) })],
    )
    const { createServerCommandContext } = await import('../server/runtime/core.mjs')
    const backupContext = createServerCommandContext()
    const backup = await backupContext.createBackupData(connection)
    assert.equal(backup.version, 12)
    assert.equal(backup.categories.find((category) => category.backupId === `category-${childCategory.insertId}`)?.parentBackupId, `category-${rootCategory.insertId}`)
    assert.deepEqual(backup.settings.generationSourceScope, {
      kind: 'category', categoryBackupId: `category-${rootCategory.insertId}`,
    })
    const cyclicBackup = structuredClone(backup)
    const rootBackupCategory = cyclicBackup.categories.find((category) => category.backupId === `category-${rootCategory.insertId}`)
    rootBackupCategory.parentBackupId = `category-${childCategory.insertId}`
    await assert.rejects(
      backupContext.restoreBackupData(connection, cyclicBackup),
      /备份中的素材分类层级存在循环/,
    )
    await backupContext.restoreBackupData(connection, backup)
    const [[restoredCategory]] = await connection.query(
      'SELECT child.parent_id FROM material_categories child WHERE child.name = ? AND child.parent_id IS NOT NULL',
      ['同名分类'],
    )
    assert.ok(Number(restoredCategory?.parent_id) > 0)
    const [[restoredSettings]] = await connection.query(
      "SELECT setting_value FROM app_settings WHERE setting_key = 'generation_source_scope'",
    )
    const restoredScope = JSON.parse(restoredSettings?.setting_value ?? 'null')
    assert.equal(restoredScope?.kind, 'category')
    assert.ok(Number(restoredScope?.categoryId) > 0)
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
