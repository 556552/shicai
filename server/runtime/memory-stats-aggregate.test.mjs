import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { memoryStatsSql } from './memory-helpers.mjs'

// 改造前 SQL 原样保留，覆盖多次复习、撤销日志、暂停分组和无日志计划的语义。
function legacyStatsSql(groupedByGroup, pauseSql = '') {
  const pause = { sql: pauseSql }
  return groupedByGroup ? `
    SELECT
      h.group_id,
      COALESCE(g.name, h.source_label, '未分组') AS group_name,
      COUNT(DISTINCT p.id) AS total_plans,
      COUNT(DISTINCT CASE WHEN ((r.status = 'pending' AND r.due_at <= NOW()) OR (r.status = 'postponed' AND (r.postponed_until <= NOW() OR (r.postponed_until IS NULL AND r.due_at <= NOW())))) ${pause.sql} THEN r.plan_id END) AS due_count,
      COUNT(DISTINCT l.id) AS reviewed_count,
      COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) AS recall_rate
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    LEFT JOIN material_groups g ON g.id = h.group_id
    LEFT JOIN memory_reviews r ON r.plan_id = p.id
    LEFT JOIN memory_review_logs l ON l.plan_id = p.id AND l.undone = 0
    WHERE p.enabled = 1 AND h.deleted_at IS NULL
    GROUP BY h.group_id, COALESCE(g.name, h.source_label, '未分组')
    ORDER BY total_plans DESC, group_name ASC
    LIMIT 12
  ` : `
    SELECT
      p.state,
      COUNT(DISTINCT p.id) AS total_plans,
      COUNT(DISTINCT CASE WHEN (r.status = 'pending' AND r.due_at <= NOW()) OR (r.status = 'postponed' AND (r.postponed_until <= NOW() OR (r.postponed_until IS NULL AND r.due_at <= NOW()))) THEN r.plan_id END) AS due_count,
      COUNT(DISTINCT l.id) AS reviewed_count,
      COALESCE(ROUND(100 * AVG(l.rating <> 'again')), 0) AS recall_rate
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    LEFT JOIN memory_reviews r ON r.plan_id = p.id
    LEFT JOIN memory_review_logs l ON l.plan_id = p.id AND l.undone = 0
    WHERE p.enabled = 1 AND h.deleted_at IS NULL
    GROUP BY p.state
    ORDER BY FIELD(p.state, 'learning', 'relearning', 'review'), p.state
  `
}

test('preaggregated memory stats match legacy weighted results without review-log products', async (context) => {
  const database = new DatabaseSync(':memory:')
  database.exec(`CREATE TABLE memory_plans (id INTEGER PRIMARY KEY, history_id INTEGER, state TEXT, enabled INTEGER, lapse_count INTEGER);
    CREATE TABLE generation_history (id INTEGER PRIMARY KEY, group_id INTEGER, source_label TEXT, deleted_at TEXT);
    CREATE TABLE material_groups (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE memory_reviews (id INTEGER PRIMARY KEY, plan_id INTEGER, status TEXT, due_at TEXT, postponed_until TEXT);
    CREATE INDEX idx_review_plan ON memory_reviews(plan_id);
    CREATE TABLE memory_review_logs (id INTEGER PRIMARY KEY, plan_id INTEGER, rating TEXT, undone INTEGER);
    CREATE INDEX idx_log_plan ON memory_review_logs(plan_id);`)
  const conn = new SqliteConnection(database, ':memory:')
  try {
    for (let group = 1; group <= 7; group += 1) database.prepare('INSERT INTO material_groups VALUES (?, ?)').run(group, `group-${group}`)
    for (let plan = 1; plan <= 120; plan += 1) {
      database.prepare('INSERT INTO generation_history VALUES (?, ?, ?, ?)').run(plan, plan % 8 || null, `source-${plan % 3}`, plan % 19 === 0 ? '2020-01-01' : null)
      database.prepare('INSERT INTO memory_plans VALUES (?, ?, ?, ?, ?)').run(plan, plan, ['learning', 'review', 'relearning'][plan % 3], plan % 17 ? 1 : 0, plan % 7)
      for (let index = 0; index < plan % 41; index += 1) {
        database.prepare('INSERT INTO memory_reviews (plan_id, status, due_at, postponed_until) VALUES (?, ?, ?, ?)').run(plan, ['reviewed', 'pending', 'postponed'][index % 3], index % 2 ? '2000-01-01' : '2099-01-01', index % 5 ? null : '2000-01-01')
      }
      for (let index = 0; index < plan % 31; index += 1) {
        database.prepare('INSERT INTO memory_review_logs (plan_id, rating, undone) VALUES (?, ?, ?)').run(plan, ['again', 'good', 'easy', null][index % 4], index % 11 === 0 ? 1 : 0)
      }
    }
    let oldMs = 0
    let newMs = 0
    for (const grouped of [true, false]) {
      for (const pause of ['', "AND p.state <> 'learning'", 'AND (h.group_id IS NULL OR h.group_id NOT IN (1, 2))', 'AND p.lapse_count < 5']) {
        let start = performance.now()
        const [previous] = await conn.query(legacyStatsSql(grouped, pause))
        oldMs += performance.now() - start
        start = performance.now()
        const [current] = await conn.query(memoryStatsSql(grouped, grouped ? pause : ''))
        newMs += performance.now() - start
        assert.deepEqual(current, previous)
      }
    }
    const [plan] = await conn.query(`EXPLAIN QUERY PLAN ${memoryStatsSql(true)}`)
    assert.ok(plan.filter((row) => /MATERIALIZE [rl]$/.test(row.detail)).length === 2)
    context.diagnostic(`SQLite :memory:, 120 mixed plans, 8 aggregate comparisons: legacy ${oldMs.toFixed(2)}ms, preaggregate ${newMs.toFixed(2)}ms; all results identical`)
  } finally {
    await conn.end()
  }
})