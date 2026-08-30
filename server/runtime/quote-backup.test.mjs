import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { loadSettings, saveSettingsToDb } from '../db/settings.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createBackupData } from './backup-create.mjs'
import { assertBackupSourceBudget } from './backup-budget.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

async function openDatabase() {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
  return connection
}

test('backup restore remaps fixed quote preferences to newly allocated quote ids', async () => {
  const connection = await openDatabase()
  try {
    const [materialGroup] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['素材库'])
    const [quoteGroup] = await connection.execute('INSERT INTO quote_groups (name) VALUES (?)', ['固定语录库'])
    const oldQuoteGroupId = Number(quoteGroup.insertId)
    const [quote] = await connection.execute(
      'INSERT INTO quote_items (group_id, value, enabled, weight) VALUES (?, ?, 1, 0)',
      [oldQuoteGroupId, '  固定且零权重\n第二行  '],
    )
    const oldQuoteId = Number(quote.insertId)
    const settings = await loadSettings(connection)
    await saveSettingsToDb(connection, {
      ...settings,
      defaultGroupId: Number(materialGroup.insertId),
      quoteSpotlightMode: 'fixed',
      quoteSpotlightGroupId: oldQuoteGroupId,
      quoteSpotlightFixedQuoteId: oldQuoteId,
    })

    const backup = await createBackupData(connection, { assetMode: 'omit' })
    const savedQuoteGroup = backup.quoteGroups.find((group) => group.name === '固定语录库')
    assert.equal(savedQuoteGroup?.backupId, `quote-group-${oldQuoteGroupId}`)
    assert.equal(savedQuoteGroup?.items[0]?.backupId, `quote-${oldQuoteId}`)
    assert.equal(backup.settings.quoteSpotlightGroupBackupId, `quote-group-${oldQuoteGroupId}`)
    assert.equal(backup.settings.quoteSpotlightFixedQuoteBackupId, `quote-${oldQuoteId}`)

    await restoreBackupData(connection, backup)

    const restored = await loadSettings(connection)
    assert.equal(restored.quoteSpotlightMode, 'fixed')
    assert.notEqual(restored.quoteSpotlightGroupId, oldQuoteGroupId)
    assert.notEqual(restored.quoteSpotlightFixedQuoteId, oldQuoteId)
    const [rows] = await connection.query(
      `SELECT q.value, q.weight, q.group_id, g.name AS group_name
       FROM quote_items q
       INNER JOIN quote_groups g ON g.id = q.group_id
       WHERE q.id = ?`,
      [restored.quoteSpotlightFixedQuoteId],
    )
    assert.equal(rows[0]?.value, '  固定且零权重\n第二行  ')
    assert.equal(Number(rows[0]?.weight), 0)
    assert.equal(Number(rows[0]?.group_id), restored.quoteSpotlightGroupId)
    assert.equal(rows[0]?.group_name, '固定语录库')
  } finally {
    await connection.end()
  }
})

test('legacy backup without quote groups restores the required default group and clears unsafe raw ids', async () => {
  const connection = await openDatabase()
  try {
    const [materialGroup] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['旧素材库'])
    const settings = await loadSettings(connection)
    await saveSettingsToDb(connection, { ...settings, defaultGroupId: Number(materialGroup.insertId) })
    const backup = await createBackupData(connection, { assetMode: 'omit' })
    const legacySettings = { ...backup.settings }
    delete legacySettings.quoteSpotlightGroupBackupId
    delete legacySettings.quoteSpotlightFixedQuoteBackupId
    const legacyBackup = {
      ...backup,
      quoteGroups: undefined,
      settings: {
        ...legacySettings,
        quoteSpotlightMode: 'fixed',
        quoteSpotlightGroupId: 77,
        quoteSpotlightFixedQuoteId: 88,
      },
    }

    await restoreBackupData(connection, legacyBackup)

    const [groups] = await connection.query('SELECT id, name FROM quote_groups WHERE deleted_at IS NULL ORDER BY id')
    assert.equal(groups.length, 1)
    assert.equal(groups[0].name, '默认语录库')
    const restored = await loadSettings(connection)
    assert.equal(restored.quoteSpotlightMode, 'daily')
    assert.equal(restored.quoteSpotlightGroupId, Number(groups[0].id))
    assert.equal(restored.quoteSpotlightFixedQuoteId, null)
  } finally {
    await connection.end()
  }
})

test('backup source budgeting excludes quote rows hidden by deleted groups', async () => {
  let sourceSql = ''
  await assertBackupSourceBudget({
    query: async (sql) => {
      sourceSql = sql
      return [[{ estimated_bytes: 0 }], []]
    },
  }, 'omit')

  assert.match(sourceSql, /FROM quote_items q\s+INNER JOIN quote_groups g ON g\.id = q\.group_id/)
  assert.match(sourceSql, /q\.deleted_at IS NULL AND g\.deleted_at IS NULL/)
})