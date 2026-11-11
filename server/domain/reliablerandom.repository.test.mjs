import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMysqlConnection } from '../db/connection.mjs'
import { createReliableRandomSchema } from '../runtime/reliable-random-schema.mjs'
import { createReliableRandomRepository, reliableRandomHash } from './reliablerandom.repository.mjs'

function input(options = {}) {
  return { name: '通用抽取', candidates: [
    { id: 'one', uniqueKey: 'one', value: '一', weight: 1, item: { label: '原内容' } },
    { id: 'two', uniqueKey: 'two', value: '二', weight: 1 },
    { id: 'three', uniqueKey: 'three', value: '三', weight: 1 },
  ], count: 1, allowRepeat: false, maxWinsPerKey: 1, ...options }
}

async function fixture(options = {}) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createReliableRandomSchema(conn)
  let queue = Promise.resolve()
  const lease = (handler) => { const next = queue.then(() => handler(conn)); queue = next.catch(() => undefined); return next }
  return { conn, commands: createReliableRandomRepository({ withConfiguredConn: lease, ...options }) }
}

test('strict sessions persist immutable configuration and reject changed create requests', async () => {
  const { conn, commands } = await fixture()
  try {
    const payload = { requestId: 'create-first', input: input() }
    const [first, retry] = await Promise.all([commands.create_reliable_random_session(payload), commands.create_reliable_random_session(payload)])
    assert.deepEqual(first, retry)
    assert.deepEqual(await commands.create_reliable_random_session({ ...payload, requestId: payload.requestId.toUpperCase() }), first)
    assert.deepEqual(await commands.get_reliable_random_session({ id: first.id }), first)
    await assert.rejects(commands.create_reliable_random_session({ ...payload, input: input({ name: 'changed' }) }), { statusCode: 409 })
    const second = await commands.create_reliable_random_session({ requestId: 'create-second', input: input() })
    const page = await commands.list_reliable_random_sessions({ limit: 1 })
    assert.equal(page.items[0].id, second.id)
    assert.equal(page.hasMore, true)
    assert.equal('config' in page.items[0], false)
    assert.equal((await commands.list_reliable_random_sessions({ beforeId: second.id })).items[0].id, first.id)
    await assert.rejects(commands.create_reliable_random_session({ requestId: 'create-seeded', input: input({ seed: 'chosen' }) }), /服务端/)
    await assert.rejects(commands.list_reliable_random_sessions({ limit: 51 }), /1-50/)
    await assert.rejects(commands.create_reliable_random_session({ requestId: 'create-invalid', input: input({ count: 0 }) }), { statusCode: 400, code: 'RELIABLE_RANDOM_REJECTED' })
    await assert.rejects(commands.create_reliable_random_session({ requestId: 'create-invalid', input: input({ name: '' }) }), { statusCode: 400, code: 'RELIABLE_RANDOM_REJECTED' })
  } finally { await conn.end() }
})

test('concurrent retries consume one round and different requests cannot oversell a strict pool', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'create-concurrent', input: input() })
    const request = { sessionId: session.id, requestId: 'draw-idempotent' }
    const [first, retry] = await Promise.all([commands.draw_reliable_random(request), commands.draw_reliable_random(request)])
    assert.deepEqual(first, retry)
    const remaining = await Promise.allSettled(Array.from({ length: 3 }, (_, index) => commands.draw_reliable_random({ sessionId: session.id, requestId: `draw-rest-${index}` })))
    const wins = [first, ...remaining.filter(result => result.status === 'fulfilled').map(result => result.value)]
    assert.equal(wins.length, 3)
    assert.equal(new Set(wins.flatMap(draw => draw.itemIds)).size, 3)
    const rejected = remaining.filter(result => result.status === 'rejected')
    assert.equal(rejected.length, 1)
    assert.equal(rejected[0].reason.statusCode, 400)
    assert.equal(rejected[0].reason.code, 'RELIABLE_RANDOM_REJECTED')
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 3)
    const other = await commands.create_reliable_random_session({ requestId: 'create-other', input: input() })
    await assert.rejects(commands.draw_reliable_random({ ...request, sessionId: other.id }), { statusCode: 409 })
    assert.equal((await commands.get_reliable_random_session({ id: other.id })).round, 0)
    await commands.close_reliable_random_session({ id: session.id })
    assert.deepEqual(await commands.draw_reliable_random(request), first)
    await assert.rejects(commands.draw_reliable_random({ sessionId: session.id, requestId: 'draw-after-close' }), { statusCode: 409, code: 'RELIABLE_RANDOM_CONFLICT' })
  } finally { await conn.end() }
})

test('draw failure rolls back both history insertion and reserved capacity', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'create-rollback', input: input() })
    const execute = conn.execute.bind(conn)
    let fail = true
    conn.execute = (sql, params) => {
      if (fail && sql.startsWith('UPDATE reliable_random_sessions SET state_json')) throw new Error('injected persistence failure')
      return execute(sql, params)
    }
    const request = { sessionId: session.id, requestId: 'draw-rollback' }
    await assert.rejects(commands.draw_reliable_random(request), error => error.message.includes('injected') && error.statusCode === undefined && error.code === undefined)
    assert.equal((await commands.list_reliable_random_draws({ sessionId: session.id })).items.length, 0)
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 0)
    fail = false
    assert.equal((await commands.draw_reliable_random(request)).round, 1)
  } finally { await conn.end() }
})

test('a lost commit acknowledgement returns the original receipt on retry', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'create-lost-commit', input: input() })
    const commit = conn.commit.bind(conn)
    conn.commit = async () => { await commit(); throw new Error('commit acknowledgement lost') }
    const request = { sessionId: session.id, requestId: 'draw-lost-commit' }
    await assert.rejects(commands.draw_reliable_random(request))
    conn.commit = commit
    const receipt = await commands.draw_reliable_random(request)
    assert.equal(receipt.round, 1)
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 1)
    assert.equal((await commands.list_reliable_random_draws({ sessionId: session.id })).items.length, 1)
    assert.deepEqual((await commands.replay_reliable_random_draw({ id: receipt.id })).draw, receipt)
  } finally { await conn.end() }
})

test('guaranteed draws honor target capacity and replay unchanged after session advances or closes', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'create-guarantee', input: input({
      maxWinsPerKey: 0, capacities: { one: 1 }, guarantee: { enabled: true, afterMisses: 1, targetKeys: ['one'] },
    }) })
    const first = await commands.draw_reliable_random({ sessionId: session.id, requestId: 'draw-guarantee' })
    assert.deepEqual(first.itemIds, ['one'])
    assert.equal(first.guaranteed, true)
    await assert.rejects(commands.draw_reliable_random({ sessionId: session.id, requestId: 'draw-exhausted-target' }), /目标|候选|库存|容量/)
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 1)
    await commands.close_reliable_random_session({ id: session.id })
    const replay = await commands.replay_reliable_random_draw({ id: first.id })
    assert.equal(replay.verified, true)
    assert.deepEqual(replay.draw, first)
    const [[row]] = await conn.execute('SELECT snapshot_json FROM reliable_random_draws WHERE id = ?', [first.id])
    const snapshot = JSON.parse(row.snapshot_json)
    assert.match(snapshot.seed, /^[a-f0-9]{64}$/)
    assert.deepEqual(snapshot.config.candidates[0].item, { label: '原内容' })
    // 当前会话即使发生外部损坏，历史重演仍只读取它自己的快照。
    await conn.execute("UPDATE reliable_random_sessions SET config_json = '{}', state_json = '{}' WHERE id = ?", [session.id])
    assert.deepEqual((await commands.replay_reliable_random_draw({ id: first.id })).draw, first)
    await assert.rejects(commands.draw_reliable_random({ sessionId: session.id, requestId: 'draw-chosen-seed', seed: 'seed' }), /服务端/)
  } finally { await conn.end() }
})

test('replay rejects changed snapshots, mismatched results and unsupported algorithm versions', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'create-integrity', input: input() })
    const draw = await commands.draw_reliable_random({ sessionId: session.id, requestId: 'draw-integrity' })
    const [[original]] = await conn.execute('SELECT snapshot_json, snapshot_hash, result_json FROM reliable_random_draws WHERE id = ?', [draw.id])
    await conn.execute('UPDATE reliable_random_draws SET snapshot_json = ? WHERE id = ?', [original.snapshot_json + ' ', draw.id])
    await assert.rejects(commands.replay_reliable_random_draw({ id: draw.id }), /摘要/)
    const snapshot = JSON.parse(original.snapshot_json)
    snapshot.algorithm = 'future-version'
    const json = JSON.stringify(snapshot)
    await conn.execute('UPDATE reliable_random_draws SET snapshot_json = ?, snapshot_hash = ? WHERE id = ?', [json, reliableRandomHash(json), draw.id])
    await assert.rejects(commands.replay_reliable_random_draw({ id: draw.id }), /版本/)
    await conn.execute('UPDATE reliable_random_draws SET snapshot_json = ?, snapshot_hash = ?, result_json = ? WHERE id = ?', [original.snapshot_json, original.snapshot_hash, '{}', draw.id])
    await assert.rejects(commands.replay_reliable_random_draw({ id: draw.id }), /不一致/)
  } finally { await conn.end() }
})

test('explicit result budgets fail without consuming rounds and history pages stay narrow', async () => {
  const { conn, commands } = await fixture({ reliableRandomLimits: { resultBytes: 10 } })
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'create-budget', input: input() })
    await assert.rejects(commands.draw_reliable_random({ sessionId: session.id, requestId: 'draw-budget' }), /预算/)
    assert.equal((await commands.get_reliable_random_session({ id: session.id })).round, 0)
    const normal = createReliableRandomRepository({ withConfiguredConn: handler => handler(conn) })
    const first = await normal.draw_reliable_random({ sessionId: session.id, requestId: 'draw-normal-a' })
    const second = await normal.draw_reliable_random({ sessionId: session.id, requestId: 'draw-normal-b' })
    const page = await normal.list_reliable_random_draws({ sessionId: session.id, limit: 1 })
    assert.equal(page.items[0].id, second.id)
    assert.equal(page.hasMore, true)
    assert.equal('values' in page.items[0], false)
    assert.equal((await normal.list_reliable_random_draws({ sessionId: session.id, beforeId: second.id })).items[0].id, first.id)
    assert.deepEqual((await normal.replay_reliable_random_draw({ id: first.id })).draw, first)
  } finally { await conn.end() }
})

test('lower write budgets preserve existing create retries, receipts and historical replay', async () => {
  const { conn, commands } = await fixture()
  try {
    const payload = { requestId: 'create-old-budget', input: input({ candidates: [
      { id: 'one', value: 'original'.repeat(300), weight: 1 }, { id: 'two', value: 'two', weight: 0 },
    ] }) }
    const session = await commands.create_reliable_random_session(payload)
    const request = { sessionId: session.id, requestId: 'draw-old-budget' }
    const first = await commands.draw_reliable_random(request)
    const reduced = createReliableRandomRepository({ withConfiguredConn: handler => handler(conn),
      reliableRandomLimits: { candidates: 1, snapshotBytes: 1024, resultBytes: 1024 } })
    // 部署缩小新写入限额不能把已提交请求误判为未执行，也不能让旧历史失去重演能力。
    assert.equal((await reduced.create_reliable_random_session(payload)).id, session.id)
    assert.deepEqual(await reduced.get_reliable_random_session({ id: session.id }), await commands.get_reliable_random_session({ id: session.id }))
    assert.deepEqual(await reduced.draw_reliable_random(request), first)
    assert.deepEqual((await reduced.replay_reliable_random_draw({ id: first.id })).draw, first)
    await reduced.close_reliable_random_session({ id: session.id })
    assert.deepEqual(await reduced.draw_reliable_random(request), first)
    await assert.rejects(reduced.create_reliable_random_session({ ...payload, requestId: 'create-new-budget' }), { code: 'RELIABLE_RANDOM_REJECTED' })
    await assert.rejects(reduced.create_reliable_random_session({ requestId: 'create-byte-budget', input: { ...payload.input, candidates: payload.input.candidates.slice(0, 1) } }), /预算/)
    await assert.rejects(reduced.create_reliable_random_session({ ...payload, input: { ...payload.input, name: 'changed' } }), { code: 'RELIABLE_RANDOM_CONFLICT' })
    assert.equal((await commands.list_reliable_random_draws({ sessionId: session.id })).items.length, 1)
  } finally { await conn.end() }
})

test('replay rejects receipt metadata that disagrees with its frozen result', async () => {
  const { conn, commands } = await fixture()
  try {
    const session = await commands.create_reliable_random_session({ requestId: 'create-metadata', input: input() })
    const draw = await commands.draw_reliable_random({ sessionId: session.id, requestId: 'draw-metadata' })
    await conn.execute('UPDATE reliable_random_draws SET guaranteed = 1 WHERE id = ?', [draw.id])
    await assert.rejects(commands.replay_reliable_random_draw({ id: draw.id }), /不一致/)
  } finally { await conn.end() }
})

test('MySQL independent connections serialize stock, same-request retries and closure', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_reliable_${process.pid}_${Date.now()}` }
  const admin = await createMysqlConnection(config, false)
  let first, second
  try {
    await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    first = await createMysqlConnection(config)
    second = await createMysqlConnection(config)
    await createReliableRandomSchema(first)
    const left = createReliableRandomRepository({ withConfiguredConn: handler => handler(first) })
    const right = createReliableRandomRepository({ withConfiguredConn: handler => handler(second) })
    const createRequest = { requestId: 'mysql-create-race', input: input() }
    const [created, createdRetry] = await Promise.all([
      left.create_reliable_random_session(createRequest), right.create_reliable_random_session(createRequest),
    ])
    assert.deepEqual(created, createdRetry)
    const creationConflict = await Promise.allSettled([
      left.create_reliable_random_session({ requestId: 'mysql-create-conflict', input: input({ name: 'left' }) }),
      right.create_reliable_random_session({ requestId: 'mysql-create-conflict', input: input({ name: 'right' }) }),
    ])
    assert.equal(creationConflict.filter(result => result.status === 'fulfilled').length, 1)
    assert.equal(creationConflict.find(result => result.status === 'rejected').reason.code, 'RELIABLE_RANDOM_CONFLICT')
    const independent = await right.create_reliable_random_session({ requestId: 'mysql-other-session', input: input() })
    const key = 'mysql-cross-session-key'
    const originalLeft = first.execute.bind(first), originalRight = second.execute.bind(second)
    let arrived = 0, releaseBoth
    const barrier = new Promise(resolve => { releaseBoth = resolve })
    const synchronizeMissingReceipt = (execute) => async (sql, params) => {
      const response = await execute(sql, params)
      if (sql.includes('FROM reliable_random_draws') && sql.includes('WHERE request_id') && params[0] === key && !response[0].length) {
        if (++arrived === 2) releaseBoth()
        await barrier
      }
      return response
    }
    // 两个会话各自持锁且均未见幂等键时竞争全局唯一键，失败方必须回滚全部占额。
    first.execute = synchronizeMissingReceipt(originalLeft)
    second.execute = synchronizeMissingReceipt(originalRight)
    const competing = await Promise.allSettled([
      left.draw_reliable_random({ sessionId: created.id, requestId: key }),
      right.draw_reliable_random({ sessionId: independent.id, requestId: key }),
    ])
    first.execute = originalLeft; second.execute = originalRight
    assert.equal(competing.filter(result => result.status === 'fulfilled').length, 1)
    assert.equal(competing.find(result => result.status === 'rejected').reason.code, 'RELIABLE_RANDOM_CONFLICT')
    assert.equal((await left.get_reliable_random_session({ id: created.id })).round
      + (await right.get_reliable_random_session({ id: independent.id })).round, 1)
    const session = await left.create_reliable_random_session({ requestId: 'mysql-session', input: input({ candidates: input().candidates.slice(0, 1) }) })
    const request = { sessionId: session.id, requestId: 'mysql-same-request' }
    const [one, retry] = await Promise.all([left.draw_reliable_random(request), right.draw_reliable_random(request)])
    assert.deepEqual(one, retry)
    assert.equal((await left.get_reliable_random_session({ id: session.id })).round, 1)
    const next = await left.create_reliable_random_session({ requestId: 'mysql-stock-session', input: input({ candidates: input().candidates.slice(0, 1) }) })
    const outcomes = await Promise.allSettled([
      left.draw_reliable_random({ sessionId: next.id, requestId: 'mysql-stock-left' }),
      right.draw_reliable_random({ sessionId: next.id, requestId: 'mysql-stock-right' }),
    ])
    assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1)
    assert.equal((await right.get_reliable_random_session({ id: next.id })).round, 1)
    await left.close_reliable_random_session({ id: next.id })
    await assert.rejects(right.draw_reliable_random({ sessionId: next.id, requestId: 'mysql-after-closed' }), /关闭/)
    const closing = await left.create_reliable_random_session({ requestId: 'mysql-closing-session', input: input() })
    const originalExecute = first.execute.bind(first)
    let releaseLock, locked
    const release = new Promise(resolve => { releaseLock = resolve })
    const acquired = new Promise(resolve => { locked = resolve })
    // 确保关闭事务持锁时另一个连接发起抽取，等待者必须读取提交后的关闭状态。
    first.execute = async (sql, params) => {
      const response = await originalExecute(sql, params)
      if (sql.includes('FOR UPDATE') && params[0] === closing.id) { locked(); await release }
      return response
    }
    const close = left.close_reliable_random_session({ id: closing.id })
    await acquired
    const originalRightExecute = second.execute.bind(second)
    let drawReachedLock
    const waiting = new Promise(resolve => { drawReachedLock = resolve })
    second.execute = (sql, params) => {
      const response = originalRightExecute(sql, params)
      if (sql.includes('FOR UPDATE') && params[0] === closing.id) drawReachedLock()
      return response
    }
    const racingDraw = right.draw_reliable_random({ sessionId: closing.id, requestId: 'mysql-racing-close' })
    await waiting
    releaseLock()
    assert.equal((await close).closed, true)
    await assert.rejects(racingDraw, /关闭/)
    assert.equal((await right.get_reliable_random_session({ id: closing.id })).round, 0)
    assert.equal((await right.list_reliable_random_draws({ sessionId: closing.id })).items.length, 0)
    first.execute = originalExecute
    second.execute = originalRightExecute
  } finally {
    await first?.end(); await second?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
    await admin.end()
  }
})