import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadRandomItemStats, syncRandomItemStats } from './random-stats.mjs'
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
