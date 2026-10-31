import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadRandomItemStats, loadRandomStatsRows, syncRandomItemStats } from './random-stats.mjs'
import { createRandomRepository } from '../domain/random.repository.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('random stats writes scale with selected items instead of every candidate', async () => {
  const queries = []
  const executions = []
  const conn = {
    async query(sql, params) {
      queries.push({ sql, params })
      return [[{ group_id: 7 }]]
    },
    async execute(sql, params) {
      executions.push({ sql, params })
      return [{ affectedRows: 1 }]
    },
  }

  await syncRandomItemStats(conn, 42, [11, 11, 12], {}, 7)

  assert.equal(queries.length, 1)
  assert.match(queries[0].sql, /SELECT DISTINCT group_id/)
  assert.equal(executions.filter(({ sql }) => sql.includes('INSERT INTO random_group_stats')).length, 1)
  const hitWrites = executions.filter(({ sql }) => sql.includes('INSERT INTO random_item_stats'))
  assert.equal(hitWrites.length, 1)
  assert.match(hitWrites[0].sql, /hit_count = hit_count \+ VALUES\(hit_count\)/)
  assert.equal(executions.some(({ sql }) => /enabled\s*=\s*1/.test(sql)), false)
})

test('random stats persist repeated hits as one aggregate update', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const [group] = await conn.execute("INSERT INTO material_groups (name) VALUES ('随机统计')")
    const groupId = Number(group.insertId)
    await conn.query(
      "INSERT INTO material_items (group_id, value, content_hash) VALUES (?, '甲', 'a'), (?, '乙', 'b'), (?, '丙', 'c')",
      [groupId, groupId, groupId],
    )
    const [itemRows] = await conn.query('SELECT id FROM material_items ORDER BY id')
    const [firstId, secondId, thirdId] = itemRows.map((row) => Number(row.id))

    await syncRandomItemStats(conn, null, [firstId, firstId, firstId, secondId], {}, groupId)

    const stats = await loadRandomItemStats(conn, [firstId, secondId, thirdId])
    assert.equal(stats[String(firstId)].hitCount, 3)
    assert.equal(stats[String(firstId)].missRounds, 0)
    assert.equal(stats[String(secondId)].hitCount, 1)
    assert.equal(stats[String(thirdId)].missRounds, 1)
  } finally {
    await conn.end()
  }
})

test('mixed generation advances every participating group in bounded batches', async () => {
  const writes = []
  const conn = {
    query: async () => [[{ group_id: 1 }]],
    execute: async (sql, params) => { writes.push({ sql, params }); return [{ affectedRows: 1 }] },
  }
  await syncRandomItemStats(conn, 1, [1], { useMixedGroups: true, activeMixedGroupIds: Array.from({ length: 2501 }, (_, index) => index + 1) }, 1)
  const rounds = writes.filter(({ sql }) => sql.includes('INSERT INTO random_group_stats'))
  assert.equal(rounds.length, 3)
  assert.deepEqual(rounds.flatMap(({ params }) => params), Array.from({ length: 2501 }, (_, index) => index + 1))
  assert.equal(writes.filter(({ sql }) => sql.includes('INSERT INTO random_item_stats')).length, 1)
})


test('candidate statistics validate bounded IDs without changing the display request contract', () => {
  assert.deepEqual(validateCommandPayload('load_random_stats', { groupId: 7 }), { groupId: 7 })
  assert.deepEqual(validateCommandPayload('load_random_stats', { itemIds: [1, '2', 1] }).itemIds, [1, 2])
  assert.deepEqual(validateCommandPayload('load_random_stats', { itemIds: [] }).itemIds, [])
  assert.equal(validateCommandPayload('load_random_stats', { itemIds: Array.from({ length: 50_000 }, (_, index) => index + 1) }).itemIds.length, 50_000)
  for (const itemIds of [[0], [-1], [1.5], [NaN], [Infinity], [Number.MAX_SAFE_INTEGER + 1], [true], [{}], null, Array(50_001).fill(1)]) {
    assert.throws(() => validateCommandPayload('load_random_stats', { itemIds }), /ID|数组|数量/)
  }
})

test('candidate statistics load beyond the display limit in narrow batches', async () => {
  const queries = []
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const [group] = await conn.execute("INSERT INTO material_groups (name) VALUES ('公平模拟')")
    const groupId = Number(group.insertId)
    await conn.query('INSERT INTO material_items (group_id, value) VALUES ?', [Array.from({ length: 1001 }, (_, index) => [groupId, `素材 ${index}`])])
    const [items] = await conn.query('SELECT id FROM material_items ORDER BY id')
    const ids = items.map((item) => Number(item.id))
    await conn.execute('UPDATE random_item_stats SET hit_count = 1 WHERE item_id <> ?', [ids.at(-1)])
    await conn.execute('INSERT INTO random_group_stats (group_id, current_round) VALUES (?, 20) ON DUPLICATE KEY UPDATE current_round = 20', [groupId])
    const commands = createRandomRepository({
      withConfiguredConn: (handler) => handler(conn),
      withConfiguredReadConn: (handler) => handler({ query: (sql, params) => { queries.push({ sql, params }); return conn.query(sql, params) } }),
      loadRandomItemStats, loadRandomStatsRows,
    })
    const display = await commands.load_random_stats({ groupId })
    assert.equal(display.length, 1000)
    assert.equal(display.some((row) => row.itemId === ids.at(-1)), false)
    queries.length = 0
    const actual = await commands.load_random_stats(validateCommandPayload('load_random_stats', { itemIds: ids }))
    assert.equal(Array.isArray(actual), false)
    assert.deepEqual(actual, await loadRandomItemStats(conn, ids))
    assert.equal(actual[String(ids.at(-1))].missRounds, 20)
    assert.equal(queries.length, 2)
    assert.deepEqual(queries.map(({ params }) => params.length), [1000, 1])
    assert.ok(queries.every(({ sql }) => !/i\.(?:value|title)\b/.test(sql)))
  } finally { await conn.end() }
})
