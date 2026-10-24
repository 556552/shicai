import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { DEFAULT_COMPETITION_INPUT } from '../../shared/competition.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createCompetitionSchema } from '../runtime/competition-schema.mjs'
import { createCompetitionCohortSchema } from '../runtime/competition-cohort-schema.mjs'
import { createCompetitionTrendSchema } from '../runtime/competition-trend-schema.mjs'
import { loadBackupCompetitionData, prepareCompetitionCohorts, restoreBackupCompetitionCohorts } from '../runtime/competition-cohort-backup.mjs'
import { prepareCompetitionRestore, restoreBackupCompetitionRuns } from '../runtime/competition-backup.mjs'
import { createCompetitionRepository } from './competition.repository.mjs'

async function fixture(size = 60) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createCompetitionSchema(conn)
  await createCompetitionCohortSchema(conn)
  await createCompetitionTrendSchema(conn)
  let queue = Promise.resolve()
  const lease = (handler) => { const result = queue.then(() => handler(conn)); queue = result.catch(() => undefined); return result }
  const commands = createCompetitionRepository({ withConfiguredConn: lease, withConfiguredReadConn: lease })
  const input = structuredClone(DEFAULT_COMPETITION_INPUT)
  input.population.size = size
  const first = await commands.create_competition_run({ requestId: 'trend-first-request', input })
  const advance = (source, requestId) => commands.advance_competition_round({ previousRunId: source.id, requestId, input: source.report.input })
  return { conn, commands, first, advance }
}

test('trends select the latest correction per round as of the anchor and keep unrelated simulations separate', async () => {
  const { conn, commands, first, advance } = await fixture()
  try {
    const single = await commands.load_competition_trend({ runId: first.id })
    assert.equal(single.cohortId, null)
    assert.deepEqual(single.rounds.map((point) => point.round), [1])
    const second = await advance(first, 'trend-second-request')
    const correctedInput = structuredClone(second.report.input)
    correctedInput.sections[0].score = 30
    const corrected = await commands.compare_competition_run({ sourceRunId: second.id, requestId: 'trend-correct-request', input: correctedInput })
    const third = await advance(corrected, 'trend-third-request')
    const trend = await commands.load_competition_trend({ runId: third.id })
    assert.deepEqual(trend.rounds.map((point) => point.runId), [first.id, corrected.id, third.id])
    assert.equal(trend.rounds[1].userTotal, corrected.report.userTotal)
    assert.equal(trend.rounds[1].sections[0].score, 30)
    assert.equal(trend.totalRounds, 3)
    assert.equal(trend.baselineAvailable, true)
    const old = await commands.load_competition_trend({ runId: second.id })
    assert.deepEqual(old.rounds.map((point) => point.runId), [first.id, second.id])
    assert.equal(old.latestRunId, third.id)
    const other = await commands.create_competition_run({ requestId: 'trend-another-request', input: first.report.input })
    assert.deepEqual((await commands.load_competition_trend({ runId: other.id })).rounds.map((point) => point.runId), [other.id])
    await assert.rejects(commands.load_competition_trend({ runId: third.id, opponentId: 'foreign-person' }), /不属于/)
  } finally { await conn.end() }
})

test('trend pagination keeps the true baseline and tracks one fixed person through reordered leaderboards', async () => {
  const { conn, commands, first, advance } = await fixture()
  try {
    const second = await advance(first, 'trend-page-second')
    const third = await advance(second, 'trend-page-third')
    const opponentId = first.report.opponents[12].id
    const page = await commands.load_competition_trend({ runId: third.id, opponentId, limit: 2 })
    assert.deepEqual(page.rounds.map((point) => point.round), [2, 3])
    assert.equal(page.baseline.runId, first.id)
    assert.equal(page.hasMore, true)
    assert.equal(page.nextBeforeRound, 2)
    for (const [point, source] of [[page.baseline, first], [page.rounds[0], second], [page.rounds[1], third]]) {
      const person = source.report.opponents.find((item) => item.id === opponentId)
      assert.equal(point.opponent.id, opponentId)
      assert.equal(point.opponent.total, person.total)
      assert.equal(point.opponent.rank, person.rank)
      assert.deepEqual(point.opponent.sectionScores, person.sectionScores)
      assert.equal(point.opponent.evolution, undefined)
    }
    const older = await commands.load_competition_trend({ runId: third.id, opponentId, limit: 2, beforeRound: page.nextBeforeRound })
    assert.deepEqual(older.rounds.map((point) => point.round), [1])
    assert.equal(older.totalRounds, 3)
    assert.equal(older.hasMore, false)
    assert.equal(older.nextBeforeRound, null)
    for (const query of [{ limit: 0 }, { limit: 51 }, { beforeRound: null }, { opponentId: 'bad[0]' }]) await assert.rejects(commands.load_competition_trend({ runId: third.id, ...query }))
  } finally { await conn.end() }
})

test('deleted rounds stay missing and a closed cohort remains readable from surviving reports', async () => {
  const { conn, commands, first, advance } = await fixture()
  try {
    const second = await advance(first, 'trend-delete-second')
    const third = await advance(second, 'trend-delete-third')
    const fourth = await advance(third, 'trend-delete-fourth')
    await commands.delete_competition_run({ id: second.id })
    let trend = await commands.load_competition_trend({ runId: third.id })
    assert.deepEqual(trend.rounds.map((point) => point.round), [1, 3])
    assert.equal(trend.totalRounds, 2)
    await commands.delete_competition_run({ id: first.id })
    await commands.delete_competition_run({ id: fourth.id })
    trend = await commands.load_competition_trend({ runId: third.id })
    assert.equal(trend.latestRunId, null)
    assert.equal(trend.baselineAvailable, false)
    assert.equal(trend.baseline.round, 3)
    assert.deepEqual(trend.rounds.map((point) => point.round), [3])
  } finally { await conn.end() }
})

test('migration and backup restore rebuild canonical trend membership after run IDs change', async () => {
  const { conn, commands, first, advance } = await fixture()
  try {
    const second = await advance(first, 'trend-restore-second')
    const input = structuredClone(second.report.input)
    input.sections[0].score = 29
    const corrected = await commands.compare_competition_run({ sourceRunId: second.id, requestId: 'trend-restore-compare', input })
    const third = await advance(corrected, 'trend-restore-third')
    const opponentId = third.report.opponents[8].id
    const original = await commands.load_competition_trend({ runId: third.id, opponentId })
    await conn.query('DROP TABLE competition_trend_runs')
    await createCompetitionTrendSchema(conn)
    assert.deepEqual(await commands.load_competition_trend({ runId: third.id, opponentId }), original)
    const backup = await loadBackupCompetitionData(conn)
    // 标准备份按旧 ID 排序；手动重排后也必须按来源恢复，不能让未来修正进入较早报告的趋势。
    backup.competitionRuns.reverse()
    const runs = prepareCompetitionRestore(backup)
    const cohorts = prepareCompetitionCohorts(backup, runs)
    await conn.query('DELETE FROM competition_cohorts')
    await restoreBackupCompetitionRuns(conn, runs)
    await restoreBackupCompetitionCohorts(conn, cohorts)
    const restoredId = (await commands.list_competition_runs()).items[0].id
    assert.notEqual(restoredId, third.id)
    const restored = await commands.load_competition_trend({ runId: restoredId, opponentId })
    assert.equal(restored.cohortId, original.cohortId)
    assert.deepEqual(restored.rounds.map(({ runId, ...point }) => { void runId; return point }), original.rounds.map(({ runId, ...point }) => { void runId; return point }))
    assert.equal(restored.baselineAvailable, true)
    assert.equal(restored.rounds.length, 3)
    const restoredSecond = (await commands.list_competition_runs()).items.find((item) => item.userTotal === second.report.userTotal && item.id !== restoredId)
    const historic = await commands.load_competition_trend({ runId: restoredSecond.id })
    assert.equal(historic.rounds[1].userTotal, second.report.userTotal)
    const cycle = structuredClone(backup)
    const root = cycle.competitionRuns.find((run) => !run.report.evolution)
    root.report.comparison = { sourceRequestId: cycle.competitionRuns.find((run) => run.report.evolution).requestId }
    root.requestHash = createHash('sha256').update(JSON.stringify({ operation: 'compare', sourceRequestId: root.report.comparison.sourceRequestId, input: root.report.input })).digest('hex')
    assert.throws(() => prepareCompetitionRestore(cycle), /循环引用/)
    assert.equal((await commands.list_competition_runs()).items.length, 4)
  } finally { await conn.end() }
})

test('5000-person tracking returns compact metrics without reading whole reports into Node', async () => {
  const { conn, commands, first, advance } = await fixture(5001)
  try {
    const second = await advance(first, 'trend-five-thousand')
    const queries = []
    const execute = conn.execute.bind(conn)
    conn.execute = (sql, params) => { queries.push(sql); return execute(sql, params) }
    const trend = await commands.load_competition_trend({ runId: second.id, opponentId: 'opponent-4999' })
    assert.equal(trend.rounds.length, 2)
    assert.ok(trend.rounds.every((point) => point.opponent.id === 'opponent-4999'))
    assert.ok(Buffer.byteLength(JSON.stringify(trend)) < 10 * 1024)
    assert.equal(queries.length, 5)
    assert.ok(queries.some((sql) => sql.includes('JSON_EXTRACT(r.report_json')))
    assert.ok(!queries.some((sql) => /SELECT\s+(?:\*|r\.report_json)/i.test(sql)))
  } finally { await conn.end() }
})