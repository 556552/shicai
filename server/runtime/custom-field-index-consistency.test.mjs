import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createMysqlConnection } from '../db/connection.mjs'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { loadMaterialPage } from './material-helpers.mjs'
import { invalidateMaterialCustomFieldIndex, syncMaterialCustomFieldIndexInBatches } from './custom-field-index.mjs'
import { matchesCustomFieldFilters, normalizeCustomFieldValues } from '../../shared/customFields.mjs'

async function fixture(schema, values) {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
  await db.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = 1', [JSON.stringify(schema)])
  for (const fields of values) {
    await db.execute('INSERT INTO material_items (group_id, item_type, value, custom_fields_json) VALUES (?, ?, ?, ?)',
      [1, 'text', '正文', JSON.stringify(normalizeCustomFieldValues(schema, fields))])
  }
  return db
}

test('long custom field filters preserve complete equality and substring semantics', async () => {
  const schema = { fields: [{ id: 'long', name: '长文本', type: 'textarea' }] }
  const values = [ { long: '甲'.repeat(1100) + '唯一_%后缀' }, { long: '甲'.repeat(1100) + '不同后缀' } ]
  const db = await fixture(schema, values)
  try {
    for (const [operator, value] of [ ['contains', '唯一_%后缀'], ['not_contains', '唯一_%后缀'],
      ['eq', values[0].long], ['neq', values[0].long] ]) {
      const filter = { fieldId: 'long', operator, value }
      const expected = values.map((customFields, index) => ({ id: index + 1, customFields }))
        .filter((item) => matchesCustomFieldFilters(item, schema, [filter])).map((item) => item.id)
      const page = await loadMaterialPage(db, { groupId: 1, customFieldFilters: [filter], limit: 20 })
      assert.deepEqual(page.items.map((item) => item.id).sort(), expected, operator)
      assert.equal(page.total, expected.length)
    }
  } finally { await db.end() }
})

test('an index batch retries when field definitions change after hydration', async () => {
  const schema = (value) => ({ fields: [{ id: 'state', name: '状态', type: 'text', defaultValue: value }] })
  const db = await fixture(schema('旧默认值'), [{}])
  // Leave the field absent so changing the schema default changes its effective value.
  await db.execute("UPDATE material_items SET custom_fields_json = '{}' WHERE id = 1")
  let changed = false, lockedReads = 0
  const conn = new Proxy(db, { get(target, key) {
    if (key === 'query') return async (sql, params) => {
      const result = await target.query(sql, params)
      if (!changed && sql.includes('SELECT i.id, i.group_id, i.revision, i.custom_fields_json')) {
        changed = true
        // A second MySQL writer can commit in this window before the index transaction starts.
        await target.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = 1', [JSON.stringify(schema('新默认值'))])
        await invalidateMaterialCustomFieldIndex(target, 1)
      }
      return result
    }
    if (key === 'execute') return async (sql, params) => {
      if (sql.includes('field_schema_json') && sql.includes('FOR UPDATE')) lockedReads++
      return target.execute(sql, params)
    }
    const value = Reflect.get(target, key, target)
    return typeof value === 'function' ? value.bind(target) : value
  } })
  try {
    await syncMaterialCustomFieldIndexInBatches((run) => run(conn), 1)
    assert.equal(changed, true)
    const page = await loadMaterialPage(db, { groupId: 1,
      customFieldFilters: [{ fieldId: 'state', operator: 'eq', value: '新默认值' }], limit: 20 })
    assert.equal(page.total, 1)
    assert.equal(await syncMaterialCustomFieldIndexInBatches((run) => run(conn), 1), 0)
    assert.ok(lockedReads >= 1, 'the final schema check must hold the group row lock through commit')
  } finally { await db.end() }
})

test('new migration preserves v84 data and rebuilds previously truncated index entries', async () => {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS.filter((migration) => migration.version <= 84))
    const schema = { fields: [{ id: 'long', name: '长文本', type: 'textarea' }] }
    const value = 'a'.repeat(1100) + '尾部'
    await db.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = 1', [JSON.stringify(schema)])
    await db.execute('INSERT INTO material_items (group_id, value, custom_fields_json) VALUES (1, ?, ?)', ['正文', JSON.stringify({ long: value })])
    await db.execute("INSERT INTO material_custom_field_index (material_id, group_id, field_id, ordinal, normalized_text) VALUES (1, 1, 'long', 0, ?)", [value.slice(0, 1000)])
    await db.execute("INSERT INTO material_custom_field_index_state (material_id, group_id, material_revision, search_text) VALUES (1, 1, 1, '')")
    const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 85)
    // A crash after the first DDL must not prevent resuming the second column.
    await db.query('ALTER TABLE material_custom_field_index ADD COLUMN normalized_value LONGTEXT NULL')
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await migration.up(db)
    const page = await loadMaterialPage(db, { groupId: 1,
      customFieldFilters: [{ fieldId: 'long', operator: 'contains', value: '尾部' }], limit: 20 })
    assert.equal(page.total, 1)
    const [[index]] = await db.query('SELECT normalized_text, normalized_value FROM material_custom_field_index')
    assert.equal(index.normalized_text.length, 1000)
    assert.equal(index.normalized_value, value)
    const [[state]] = await db.query('SELECT schema_hash FROM material_custom_field_index_state')
    assert.match(state.schema_hash, /^[a-f0-9]{64}$/)
  } finally { await db.end() }
})

test('schema hashes also rebuild changed defaults when the previous invalidation was lost', async () => {
  const schema = (value) => ({ fields: [{ id: 'state', name: '状态', type: 'text', defaultValue: value }] })
  const db = await fixture(schema('旧值'), [{}])
  try {
    await db.execute("UPDATE material_items SET custom_fields_json = '{}' WHERE id = 1")
    await syncMaterialCustomFieldIndexInBatches((run) => run(db), 1)
    await db.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = 1', [JSON.stringify(schema('新值'))])
    const page = await loadMaterialPage(db, { groupId: 1,
      customFieldFilters: [{ fieldId: 'state', operator: 'eq', value: '新值' }], limit: 20 })
    assert.equal(page.total, 1)
  } finally { await db.end() }
})

const mysqlTest = process.env.MYSQL_TEST_PORT ? test : test.skip
mysqlTest('MySQL upgrades v84, filters complete values and rejects stale schema hydration across two connections', async () => {
  const database = `shicai_field_index_${process.pid}_${Date.now()}`
  const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_TEST_PORT), user: process.env.MYSQL_TEST_USER || 'root',
    password: process.env.MYSQL_TEST_PASSWORD || '', database }
  const admin = await createMysqlConnection(config, false)
  let db, writer
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    db = await createMysqlConnection(config)
    writer = await createMysqlConnection(config)
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS.filter((migration) => migration.version <= 84))
    const schema = (value) => ({ fields: [{ id: 'long', name: '长文本', type: 'textarea' },
      { id: 'state', name: '状态', type: 'text', defaultValue: value }] })
    const [group] = await db.execute('INSERT INTO material_groups (name, field_schema_json) VALUES (?, ?)', ['字段回归', JSON.stringify(schema('旧默认值'))])
    const groupId = Number(group.insertId)
    const values = ['甲'.repeat(1100) + '唯一_%后缀', '甲'.repeat(1100) + '不同后缀']
    const ids = []
    for (const value of values) {
      const [item] = await db.execute('INSERT INTO material_items (group_id, value, custom_fields_json) VALUES (?, ?, ?)',
        [groupId, '正文', JSON.stringify({ long: value })])
      ids.push(Number(item.insertId))
      await db.execute('INSERT INTO material_custom_field_index (material_id, group_id, field_id, ordinal, normalized_text) VALUES (?, ?, ?, 0, ?)',
        [item.insertId, groupId, 'long', value.slice(0, 1000)])
      await db.execute("INSERT INTO material_custom_field_index_state (material_id, group_id, material_revision, search_text) VALUES (?, ?, 1, '')", [item.insertId, groupId])
    }
    // Verify safe resumption after a partially committed MySQL DDL migration.
    await db.query('ALTER TABLE material_custom_field_index ADD COLUMN normalized_value LONGTEXT NULL')
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await SCHEMA_MIGRATIONS.find((migration) => migration.version === 85).up(db)
    for (const [operator, value, expected] of [['contains', '唯一_%后缀', [ids[0]]], ['not_contains', '唯一_%后缀', [ids[1]]],
      ['eq', values[0], [ids[0]]], ['neq', values[0], [ids[1]]]]) {
      const page = await loadMaterialPage(db, { groupId, customFieldFilters: [{ fieldId: 'long', operator, value }], limit: 20 })
      assert.deepEqual(page.items.map((item) => item.id), expected, operator)
    }
    await invalidateMaterialCustomFieldIndex(db, groupId)
    let changed = false, lockedReads = 0
    const conn = new Proxy(db, { get(target, key) {
      if (key === 'query') return async (sql, params) => {
        const result = await target.query(sql, params)
        if (!changed && sql.includes('SELECT i.id, i.group_id, i.revision, i.custom_fields_json')) {
          changed = true
          await writer.beginTransaction()
          try {
            await writer.execute('SELECT id FROM material_groups WHERE id = ? FOR UPDATE', [groupId])
            await writer.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = ?', [JSON.stringify(schema('新默认值')), groupId])
            await invalidateMaterialCustomFieldIndex(writer, groupId)
            await writer.commit()
          } catch (error) { await writer.rollback(); throw error }
        }
        return result
      }
      if (key === 'execute') return async (sql, params) => {
        if (sql.includes('field_schema_json') && sql.includes('FOR UPDATE')) lockedReads++
        return target.execute(sql, params)
      }
      const value = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    } })
    await syncMaterialCustomFieldIndexInBatches((run) => run(conn), groupId)
    const page = await loadMaterialPage(db, { groupId,
      customFieldFilters: [{ fieldId: 'state', operator: 'eq', value: '新默认值' }], limit: 20 })
    assert.equal(page.total, 2)
    assert.ok(lockedReads >= 2, 'stale hydration must retry and reacquire the current schema row lock')
    assert.equal(await syncMaterialCustomFieldIndexInBatches((run) => run(conn), groupId), 0)
    const [[column]] = await db.query("SELECT DATA_TYPE AS type FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_custom_field_index' AND COLUMN_NAME = 'normalized_value'")
    assert.equal(column.type, 'longtext')
  } finally {
    await writer?.end().catch(() => undefined)
    await db?.end().catch(() => undefined)
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``).catch(() => undefined)
    await admin.end().catch(() => undefined)
  }
})