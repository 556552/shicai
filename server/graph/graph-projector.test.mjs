import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'

async function isolatedProjector({ loseOn, failProjection = false } = {}) {
  const source = await readFile(new URL('./graph-projector.mjs', import.meta.url), 'utf8')
  let owner = null
  let processed = false
  let projected = 0
  let failureWrites = 0
  let stateErrors = 0
  const conn = {
    async query(sql) {
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]]
      return [[], []]
    },
    async execute(sql, params) {
      if (sql.includes('SELECT id, event_type')) return [[
        { id: 1, event_type: 'relation_upsert', due: 1, attempts: 0 },
        { id: 2, event_type: 'relation_upsert', due: 1, attempts: 0 },
      ]]
      if (sql.includes('owner_token = ?') && sql.includes('id IN')) {
        owner = params[0]
        if (loseOn === 'before') owner = 'new-owner'
        return [{ affectedRows: 2 }]
      }
      if (sql.includes('SET next_attempt_at')) return [{ affectedRows: owner === params[1] && !processed ? 1 : 0 }]
      if (sql.includes('SET processed_at')) {
        if (loseOn === 'confirm') owner = 'new-owner'
        return [{ affectedRows: owner === params[1] && !processed ? 1 : 0 }]
      }
      if (sql.includes('SET attempts')) {
        const fenced = sql.includes('owner_token = ?') && sql.includes('processed_at IS NULL')
        const affectedRows = !fenced || (owner === params.at(-1) && !processed) ? 1 : 0
        failureWrites += affectedRows
        return [{ affectedRows }]
      }
      if (sql.includes("status = 'error'")) stateErrors += 1
      return [{ affectedRows: 1 }]
    },
  }
  const projectEvent = async () => {
    projected += 1
    if (loseOn === 'error') {
      owner = 'new-owner'
      processed = true
    }
    if (failProjection) throw new Error('graph offline')
  }
  const context = {
    neo4jGraphEnabled: () => true,
    withConfiguredConn: (handler) => handler(conn),
    GRAPH_PROJECTION_BATCH_SIZE: 200,
    randomBytes: () => ({ toString: () => 'initial-owner' }),
    projectEvent,
    nextRetryAt: () => '2026-09-13 00:00:00',
    errorMessage: (error) => error.message,
  }
  const body = source.slice(source.indexOf('export async function runGraphProjectionOnce(')).replace(/^export /, '')
  const run = new Function(...Object.keys(context), `let graphProjectionRunning = false; return (${body})`)(...Object.values(context))
  return { run, observed: () => ({ projected, failureWrites, stateErrors }) }
}

test('a graph worker stops before projecting a reclaimed event', async () => {
  const runtime = await isolatedProjector({ loseOn: 'before' })
  assert.equal(await runtime.run(), false)
  assert.equal(runtime.observed().projected, 0)
})

test('a graph worker stops its batch when completion no longer owns the event', async () => {
  const runtime = await isolatedProjector({ loseOn: 'confirm' })
  assert.equal(await runtime.run(), false)
  assert.equal(runtime.observed().projected, 1)
})

test('an expired graph worker cannot overwrite a successor completion with its failure', async () => {
  const runtime = await isolatedProjector({ loseOn: 'error', failProjection: true })
  await runtime.run().catch(() => undefined)
  assert.deepEqual(runtime.observed(), { projected: 1, failureWrites: 0, stateErrors: 0 })
})

test('an owned graph failure records a retry and surfaces the underlying error', async () => {
  const runtime = await isolatedProjector({ failProjection: true })
  await assert.rejects(runtime.run(), /graph offline/)
  assert.deepEqual(runtime.observed(), { projected: 1, failureWrites: 1, stateErrors: 1 })
})

test('graph rebuilds renew ownership between bounded projection batches', async () => {
  const source = await readFile(new URL('./graph-projector.mjs', import.meta.url), 'utf8')
  let batch = 0
  let writes = 0
  let renewals = 0
  const context = {
    GRAPH_SPACE: 'test', GRAPH_PROJECTION_BATCH_SIZE: 10,
    executeGraphQuery: async () => { writes += 1 },
    projectRelationBatch: async () => { writes += 1 },
    withConfiguredConn: (handler) => handler({
      execute: async () => [[...(++batch <= 2 ? [{ id: batch }] : [])]],
    }),
  }
  const offset = source.indexOf('async function rebuildProjection(')
  const body = source.slice(offset, source.indexOf('async function projectEvent(', offset)).trim()
  const rebuild = new Function(...Object.keys(context), `return (${body})`)(...Object.values(context))
  await assert.rejects(rebuild(async () => {
    if (++renewals === 5) throw new Error('lease lost')
  }), /lease lost/)
  assert.equal(writes, 4)
})

test('MySQL graph claims renew and fence completion and failure writes', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const database = `shicai_graph_audit_${process.pid}_${Date.now()}`
  const config = {
    driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database,
  }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await conn.query(`CREATE TABLE graph_projection_outbox (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, event_type VARCHAR(40), entity_key VARCHAR(160),
      payload_json LONGTEXT, attempts INT DEFAULT 0, next_attempt_at TIMESTAMP NULL,
      owner_token VARCHAR(80), processed_at TIMESTAMP NULL, last_error VARCHAR(1000)
    ) ENGINE=InnoDB`)
    await conn.query(`CREATE TABLE graph_projection_state (
      id INT PRIMARY KEY, status VARCHAR(20), last_outbox_id BIGINT, last_success_at TIMESTAMP NULL,
      last_rebuild_at TIMESTAMP NULL, last_error VARCHAR(1000)
    ) ENGINE=InnoDB`)
    await conn.query("INSERT INTO graph_projection_state (id, status) VALUES (1, 'idle')")
    const source = await readFile(new URL('./graph-projector.mjs', import.meta.url), 'utf8')
    let loseOwnership = false
    const context = {
      neo4jGraphEnabled: () => true,
      withConfiguredConn: (handler) => handler(conn),
      GRAPH_PROJECTION_BATCH_SIZE: 200,
      randomBytes: () => ({ toString: () => 'original-owner' }),
      projectEvent: async (event) => {
        if (!loseOwnership) return
        await conn.execute(
          'UPDATE graph_projection_outbox SET owner_token = ?, processed_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['new-owner', event.id],
        )
        throw new Error('old worker failed')
      },
      nextRetryAt: () => '2026-09-13 00:00:00',
      errorMessage: (error) => error.message,
    }
    const body = source.slice(source.indexOf('export async function runGraphProjectionOnce(')).replace(/^export /, '')
    const run = new Function(...Object.keys(context), `let graphProjectionRunning = false; return (${body})`)(...Object.values(context))
    await conn.query("INSERT INTO graph_projection_outbox (event_type) VALUES ('relation_upsert')")
    assert.equal(await run(), true)
    const [[ready]] = await conn.query('SELECT status, last_outbox_id FROM graph_projection_state WHERE id = 1')
    assert.equal(ready.status, 'ready')
    assert.equal(Number(ready.last_outbox_id), 1)

    await conn.query("INSERT INTO graph_projection_outbox (event_type) VALUES ('relation_upsert')")
    loseOwnership = true
    assert.equal(await run(), false)
    const [[event]] = await conn.query('SELECT attempts, owner_token, last_error FROM graph_projection_outbox WHERE id = 2')
    assert.equal(Number(event.attempts), 0)
    assert.equal(event.owner_token, 'new-owner')
    assert.equal(event.last_error, null)
  } finally {
    await conn?.end().catch(() => undefined)
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.end()
  }
})