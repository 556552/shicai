import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'
import { createRelationsRepository } from './relations.repository.mjs'

function repository(conn) {
  return createRelationsRepository({
    actorLabel: () => 'relation-audit',
    withConfiguredConn: (handler) => handler(conn),
    writeOperationJournal: async () => undefined,
  })
}

async function seedRelations(conn) {
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name, field_schema_json) VALUES (?, ?)', [
    'relation audit', JSON.stringify({ version: 1, fields: [
      { id: 'related_items', name: 'Related', type: 'relation', relationTypeKey: 'references' },
    ] }),
  ])
  const ids = []
  for (const title of ['first', 'second', 'third']) {
    const [item] = await conn.execute('INSERT INTO material_items (group_id, title, value) VALUES (?, ?, ?)', [
      group.insertId, title, title,
    ])
    ids.push(Number(item.insertId))
  }
  const payload = { sourceItemId: ids[0], targetItemId: ids[1], typeKey: 'references', context: '' }
  const saved = await repository(conn).save_material_relation(payload)
  return { ids, payload: { ...payload, id: saved.id, expectedRevision: saved.revision } }
}

test('moving a relation clears the custom relation fields of its former endpoints', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    const { ids, payload } = await seedRelations(conn)
    await repository(conn).save_material_relation({ ...payload, sourceItemId: ids[2] })
    const [rows] = await conn.query('SELECT id, custom_fields_json FROM material_items ORDER BY id')
    const fields = new Map(rows.map((row) => [Number(row.id), JSON.parse(row.custom_fields_json)]))
    assert.deepEqual(fields.get(ids[0]).related_items, [])
    assert.deepEqual(fields.get(ids[1]).related_items, [ids[2]])
    assert.deepEqual(fields.get(ids[2]).related_items, [ids[1]])
  } finally {
    await conn.end()
  }
})

test('relation revision checks hold the row lock through updates and deletes', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    const { payload } = await seedRelations(conn)
    const queries = []
    const tracked = {
      driver: conn.driver,
      beginTransaction: () => conn.beginTransaction(), commit: () => conn.commit(), rollback: () => conn.rollback(),
      query: (...args) => conn.query(...args),
      execute: async (sql, params) => { queries.push(sql); return conn.execute(sql, params) },
    }
    const updated = await repository(tracked).save_material_relation({ ...payload, context: 'updated' })
    await repository(tracked).delete_material_relation({ id: payload.id, expectedRevision: updated.revision })
    const reads = queries.filter((sql) => /SELECT .*revision.* FROM material_relations WHERE id = \?/.test(sql))
    assert.equal(reads.length, 2)
    assert.ok(reads.every((sql) => /FOR UPDATE/.test(sql)), 'both revision reads must serialize concurrent writers')
  } finally {
    await conn.end()
  }
})

test('MySQL concurrent relation edits reject the stale expected revision', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const database = `shicai_relation_audit_${process.pid}_${Date.now()}`
  const config = {
    driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database,
  }
  const admin = await createMysqlConnection(config, false)
  let first
  let second
  let releaseFirst
  let firstPending
  let secondPending
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    first = await createMysqlConnection(config)
    second = await createMysqlConnection(config)
    const { payload } = await seedRelations(first)
    let notifyRead
    const firstRead = new Promise((resolve) => { notifyRead = resolve })
    const holdFirst = new Promise((resolve) => { releaseFirst = resolve })
    const originalExecute = first.execute.bind(first)
    first.execute = async (sql, params) => {
      const result = await originalExecute(sql, params)
      if (/SELECT .*revision.* FROM material_relations WHERE id = \?/.test(sql)) {
        notifyRead()
        await holdFirst
      }
      return result
    }
    firstPending = repository(first).save_material_relation({ ...payload, context: 'first edit' })
    await firstRead
    secondPending = repository(second).save_material_relation({ ...payload, context: 'second edit' })
      .then((value) => ({ value }), (error) => ({ error }))
    await new Promise((resolve) => setTimeout(resolve, 40))
    releaseFirst()
    assert.equal((await firstPending).revision, 2)
    const outcome = await secondPending
    assert.equal(outcome.error?.code, 'REVISION_CONFLICT')
    const [[row]] = await first.query('SELECT revision, context_text FROM material_relations WHERE id = ?', [payload.id])
    assert.equal(Number(row.revision), 2)
    assert.equal(row.context_text, 'first edit')
  } finally {
    releaseFirst?.()
    await firstPending?.catch(() => undefined)
    await secondPending
    await first?.end().catch(() => undefined)
    await second?.end().catch(() => undefined)
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.end()
  }
})