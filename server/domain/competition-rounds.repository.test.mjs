import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { DEFAULT_COMPETITION_INPUT } from '../../shared/competition.mjs'
import { DEFAULT_EVOLUTION_CONFIG } from '../../shared/competitionEvolution.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createCompetitionSchema } from '../runtime/competition-schema.mjs'
import { createCompetitionCohortSchema } from '../runtime/competition-cohort-schema.mjs'
import { createCompetitionTrendSchema } from '../runtime/competition-trend-schema.mjs'
import { loadBackupCompetitionData, prepareCompetitionCohorts, restoreBackupCompetitionCohorts } from '../runtime/competition-cohort-backup.mjs'
import { COMPETITION_REPORT_MAX_BYTES, prepareCompetitionRestore, restoreBackupCompetitionRuns } from '../runtime/competition-backup.mjs'
import { createCompetitionRepository } from './competition.repository.mjs'

async function fixture(size = 60) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createCompetitionSchema(conn)
  await createCompetitionCohortSchema(conn)
  await createCompetitionTrendSchema(conn)
  let queue = Promise.resolve()
  const lease = (handler) => {
    const result = queue.then(() => handler(conn))
    queue = result.catch(() => undefined)
    return result
  }
  const commands = createCompetitionRepository({ withConfiguredConn: lease, withConfiguredReadConn: lease })
  const input = structuredClone(DEFAULT_COMPETITION_INPUT)
  input.population.size = size
  const baseline = await commands.create_competition_run({ requestId: 'round-baseline-request', input })
  return { conn, commands, baseline }
}

function advance(run, requestId, overrides = {}) {
  return { previousRunId: run.id, requestId, input: structuredClone(run.report.input), intervalDays: 7, ...overrides }
}

async function roundtrip(conn) {
  const backup = await loadBackupCompetitionData(conn)
  const runs = prepareCompetitionRestore(backup)
  const cohorts = prepareCompetitionCohorts(backup, runs)
  await conn.query('DELETE FROM competition_cohorts')
  await restoreBackupCompetitionRuns(conn, runs)
  await restoreBackupCompetitionCohorts(conn, cohorts)
  return backup
}

test('competition round advancement preserves baseline, inherits rules and returns idempotent results', async () => {
  const { conn, commands, baseline } = await fixture()
  try {
    assert.equal((await commands.load_competition_cohort({ runId: baseline.id })).cohortId, null)
    const payload = advance(baseline, 'round-two-request', { config: { ...DEFAULT_EVOLUTION_CONFIG, eventProbability: 1, noiseRate: 0 } })
    const second = await commands.advance_competition_round(payload)
    assert.equal(second.report.evolution.round, 2)
    assert.deepEqual(await commands.advance_competition_round(payload), second)
    assert.deepEqual(await commands.get_competition_run({ id: baseline.id }), baseline)
    const current = await commands.load_competition_cohort({ runId: baseline.id })
    assert.equal(current.latestRunId, second.id)
    assert.equal(current.round, 2)
    const third = await commands.advance_competition_round(advance(second, 'round-three-request'))
    assert.equal(third.report.evolution.round, 3)
    assert.deepEqual(third.report.evolution.config, second.report.evolution.config)
    await assert.rejects(commands.advance_competition_round(advance(third, 'round-rules-change', { config: DEFAULT_EVOLUTION_CONFIG })), /规则已固定/)
    await assert.rejects(commands.advance_competition_round({ ...payload, input: { ...payload.input, title: '另一份输入' } }), /同一请求/)
  } finally { await conn.end() }
})

test('concurrent advancement commits exactly one round and identical concurrent retries share one receipt', async () => {
  const { conn, commands, baseline } = await fixture()
  try {
    const results = await Promise.allSettled([
      commands.advance_competition_round(advance(baseline, 'race-next-request-a')),
      commands.advance_competition_round(advance(baseline, 'race-next-request-b')),
    ])
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
    const rejected = results.find((result) => result.status === 'rejected')
    assert.equal(rejected.reason.statusCode, 409)
    const current = await commands.load_competition_cohort({ runId: baseline.id })
    const run = await commands.get_competition_run({ id: current.latestRunId })
    const payload = advance(run, 'race-same-request')
    const [left, right] = await Promise.all([commands.advance_competition_round(payload), commands.advance_competition_round(payload)])
    assert.deepEqual(left, right)
    assert.equal(left.report.evolution.round, 3)
    assert.equal((await commands.list_competition_runs()).items.length, 3)
  } finally { await conn.end() }
})

test('current round correction preserves opponent events and scores without advancing time', async () => {
  const { conn, commands, baseline } = await fixture()
  try {
    const second = await commands.advance_competition_round(advance(baseline, 'compare-next-request'))
    const input = structuredClone(second.report.input)
    input.sections[0].score = input.sections[0].maxScore
    const payload = { sourceRunId: second.id, requestId: 'compare-current-request', input }
    const compared = await commands.compare_competition_run(payload)
    assert.equal(compared.report.evolution.round, 2)
    assert.equal(compared.report.evolution.operation, 'compare')
    const originals = new Map(second.report.opponents.map((person) => [person.id, person]))
    for (const person of compared.report.opponents) {
      assert.equal(person.total, originals.get(person.id).total)
      assert.deepEqual(person.evolution.state, originals.get(person.id).evolution.state)
      assert.deepEqual(person.evolution.events, originals.get(person.id).evolution.events)
    }
    assert.deepEqual(await commands.compare_competition_run(payload), compared)
    await assert.rejects(commands.advance_competition_round(advance(second, 'compare-stale-source')), /更新的报告/)
    const third = await commands.advance_competition_round(advance(compared, 'compare-to-third'))
    assert.equal(third.report.evolution.round, 3)
  } finally { await conn.end() }
})

test('evolution snapshots and cohort pointers survive backup ID remapping and reject corrupt explanations', async () => {
  const { conn, commands, baseline } = await fixture()
  try {
    const second = await commands.advance_competition_round(advance(baseline, 'backup-next-request'))
    const backup = await loadBackupCompetitionData(conn)
    for (const mutate of [
      (report) => { report.opponents[0].evolution.components.event += 1 },
      (report) => { report.opponents[0].evolution.state.growth[0] += 1 },
      (report) => { report.evolution.summary.improved += 1 },
      (report) => { report.evolution.previousRequestId = 'different-parent-request' },
      (report) => { report.evolution.eventCatalogVersion = 99 },
      (report) => { delete report.opponents.find((person) => person.evolution.events.length).evolution.events[0].reasonId },
      (report) => { report.opponents.find((person) => person.evolution.events.length).evolution.events[0].reasonId = 5000 },
      (report) => {
        const events = report.opponents.flatMap((person) => person.evolution.events)
        events[1].reasonId = events[0].reasonId
      },
      (report) => {
        const event = report.opponents.find((person) => person.evolution.events.some((item) => item.impact !== 0)).evolution.events[0]
        event.code = event.impact > 0 ? (event.term === 'long' ? 'review_gap' : 'distracted') : (event.term === 'long' ? 'practice' : 'focused')
      },
    ]) {
      const malformed = structuredClone(backup)
      mutate(malformed.competitionRuns.find((run) => run.report.evolution).report)
      assert.throws(() => prepareCompetitionRestore(malformed), /备份模拟/)
    }
    const legacy = structuredClone(backup)
    const legacyReport = legacy.competitionRuns.find((run) => run.report.evolution).report
    legacyReport.evolution.eventCatalogVersion = 1
    for (const person of legacyReport.opponents) for (const event of person.evolution.events) delete event.reasonId
    assert.doesNotThrow(() => prepareCompetitionRestore(legacy))
    await roundtrip(conn)
    const page = await commands.list_competition_runs()
    const restored = await commands.get_competition_run({ id: page.items[0].id })
    assert.notEqual(restored.id, second.id)
    assert.deepEqual(restored.report, second.report)
    const current = await commands.load_competition_cohort({ runId: restored.id })
    assert.equal(current.latestRunId, restored.id)
    const third = await commands.advance_competition_round(advance(restored, 'restored-third-request'))
    assert.equal(third.report.evolution.round, 3)
  } finally { await conn.end() }
})

test('deleted baseline does not prevent continuation and deleted latest closes the cohort through backup', async () => {
  const { conn, commands, baseline } = await fixture()
  try {
    const payload = advance(baseline, 'deleted-baseline-next', { config: { ...DEFAULT_EVOLUTION_CONFIG, noiseRate: 0 } })
    const second = await commands.advance_competition_round(payload)
    await commands.delete_competition_run({ id: baseline.id })
    assert.deepEqual(await commands.advance_competition_round({ ...payload, config: undefined }), second)
    const backup = await roundtrip(conn)
    assert.equal(backup.competitionCohorts[0].rootRequestId, null)
    const restored = await commands.get_competition_run({ id: (await commands.list_competition_runs()).items[0].id })
    const third = await commands.advance_competition_round(advance(restored, 'after-deleted-baseline'))
    await commands.delete_competition_run({ id: third.id })
    await assert.rejects(commands.advance_competition_round(advance(restored, 'after-deleted-latest')), /最新报告已删除/)
    const closed = await roundtrip(conn)
    assert.equal(closed.competitionCohorts[0].latestRequestId, null)
    const survivor = await commands.get_competition_run({ id: (await commands.list_competition_runs()).items[0].id })
    await assert.rejects(commands.load_competition_cohort({ runId: survivor.id }), /最新报告已删除/)
  } finally { await conn.end() }
})

test('5000 opponents evolve with bounded snapshot size and strict backup roundtrip', async () => {
  const { conn, commands, baseline } = await fixture(5001)
  try {
    const next = await commands.advance_competition_round(advance(baseline, 'five-thousand-next'))
    assert.equal(next.report.opponents.length, 5000)
    assert.ok(Buffer.byteLength(JSON.stringify(next.report)) <= COMPETITION_REPORT_MAX_BYTES)
    await roundtrip(conn)
    const restored = await commands.get_competition_run({ id: (await commands.list_competition_runs()).items[0].id })
    assert.deepEqual(restored.report, next.report)
  } finally { await conn.end() }
})

test('fractional evolution restores full-score subtraction, zero-score boundaries and negative zero deltas', async () => {
  for (const full of [true, false]) {
    const { conn, commands } = await fixture(2)
    try {
      const baseline = await commands.create_competition_run({
        requestId: `fractional-baseline-${full}`,
        input: { seed: 'fractional-evolution', totalOnly: true,
          sections: [{ id: 'total', maxScore: 0.3, score: full ? 0.3 : 0, step: 0.1 }],
          population: { size: 2, meanRate: full ? 1 : 0, spread: 0, volatility: 0 } },
      })
      const second = await commands.advance_competition_round(advance(baseline, `fractional-next-${full}`, {
        intervalDays: 28,
        config: { eventProbability: 1, positiveRatio: full ? 0 : 1, longTermRatio: 0, minImpactRate: 0.15, maxImpactRate: 0.15, noiseRate: 0 },
      }))
      const person = second.report.opponents[0]
      assert.equal(person.total, full ? 0.2 : 0.1)
      assert.equal(person.evolution.delta, full ? -0.1 : 0.1)
      const backup = await loadBackupCompetitionData(conn)
      for (const difference of [full ? -0.2 : 0.2, full ? -0.1001 : 0.1001, NaN]) {
        const malformed = structuredClone(backup)
        malformed.competitionRuns.at(-1).report.opponents[0].evolution.sectionDeltas.total = difference
        assert.throws(() => prepareCompetitionRestore(malformed), /备份模拟/)
      }
      const signedZero = structuredClone(backup)
      signedZero.competitionRuns.at(-1).report.evolution.userDelta = -0
      assert.doesNotThrow(() => prepareCompetitionRestore(signedZero))
      await roundtrip(conn)
      const restored = await commands.get_competition_run({ id: (await commands.list_competition_runs()).items[0].id })
      assert.deepEqual(restored.report, second.report)
      const third = await commands.advance_competition_round(advance(restored, `fractional-third-${full}`, { intervalDays: 28 }))
      assert.equal(third.report.evolution.round, 3)
      assert.equal(third.report.opponents[0].evolution.delta, 0)
      const unchanged = await loadBackupCompetitionData(conn)
      unchanged.competitionRuns.at(-1).report.opponents[0].evolution.sectionDeltas.total = -0
      assert.doesNotThrow(() => prepareCompetitionRestore(unchanged))
    } finally { await conn.end() }
  }
})