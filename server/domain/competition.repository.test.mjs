import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { DEFAULT_COMPETITION_INPUT, normalizeCompetitionInput } from '../../shared/competition.mjs'
import { READ_COMMAND_NAMES, RETRYABLE_COMMAND_NAMES } from '../../shared/commandMetadata.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createCompetitionSchema } from '../runtime/competition-schema.mjs'
import { createCompetitionCohortSchema } from '../runtime/competition-cohort-schema.mjs'
import { createCompetitionTrendSchema } from '../runtime/competition-trend-schema.mjs'
import { COMPETITION_REPORT_MAX_BYTES, loadBackupCompetitionRuns, prepareCompetitionRestore, restoreBackupCompetitionRuns } from '../runtime/competition-backup.mjs'
import { changeResourcesForCommand } from '../runtime/change-events.mjs'
import { createCompetitionRepository } from './competition.repository.mjs'

async function fixture() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createCompetitionSchema(conn)
  await createCompetitionCohortSchema(conn)
  await createCompetitionTrendSchema(conn)
  let queue = Promise.resolve()
  const lease = (handler) => { const result = queue.then(() => handler(conn)); queue = result.catch(() => undefined); return result }
  const commands = createCompetitionRepository({ withConfiguredConn: lease })
  return { conn, commands }
}

test('competition records preserve immutable snapshots, reject reused requests and paginate without report loading', async () => {
  const { conn, commands } = await fixture()
  try {
    const input = structuredClone(DEFAULT_COMPETITION_INPUT)
    const first = await commands.create_competition_run({ requestId: 'competition-first', input })
    assert.deepEqual(await commands.create_competition_run({ requestId: 'competition-first', input }), first)
    assert.deepEqual(await commands.get_competition_run({ id: first.id }), first)
    await assert.rejects(commands.create_competition_run({ requestId: 'competition-first', input: { ...input, title: '另一场考试' } }), /不同/)
    const second = await commands.create_competition_run({ requestId: 'competition-second', input })
    const page = await commands.list_competition_runs({ limit: 1 })
    assert.equal(page.items[0].id, second.id)
    assert.equal(page.hasMore, true)
    assert.equal('report' in page.items[0], false)
    const older = await commands.list_competition_runs({ limit: 1, beforeId: second.id })
    assert.equal(older.items[0].id, first.id)
    assert.equal(older.hasMore, false)
    assert.equal((await commands.delete_competition_run({ id: first.id })).deleted, true)
    const [[deleted]] = await conn.execute('SELECT report_json FROM competition_runs WHERE id = ?', [first.id])
    assert.equal(deleted.report_json, '{}')
    await assert.rejects(commands.get_competition_run({ id: first.id }), /已删除/)
    await assert.rejects(commands.create_competition_run({ requestId: 'competition-first', input }), /已删除/)
    assert.equal((await commands.list_competition_runs()).items.length, 1)
  } finally { await conn.end() }
})

test('competition create without a seed remains deterministic across retries and handles concurrent requests', async () => {
  const { conn, commands } = await fixture()
  try {
    const input = structuredClone(DEFAULT_COMPETITION_INPUT)
    delete input.seed
    const [left, right] = await Promise.all([
      commands.create_competition_run({ requestId: 'competition-concurrent', input }),
      commands.create_competition_run({ requestId: 'competition-concurrent', input }),
    ])
    assert.deepEqual(left, right)
    assert.equal((await commands.list_competition_runs()).items.length, 1)
    assert.equal(left.report.input.seed, 'competition:competition-concurrent')
    await assert.rejects(commands.list_competition_runs({ limit: 0 }), /1-50/)
    await assert.rejects(commands.get_competition_run({ id: -1 }), /ID/)
  } finally { await conn.end() }
})

test('competition backup roundtrip preserves reports and validates snapshots before writing', async () => {
  const { conn, commands } = await fixture()
  try {
    const original = await commands.create_competition_run({ requestId: 'competition-backup', input: DEFAULT_COMPETITION_INPUT })
    const competitionRuns = await loadBackupCompetitionRuns(conn)
    const corrupted = structuredClone(competitionRuns)
    corrupted[0].report.opponents[0].total += 1
    assert.throws(() => prepareCompetitionRestore({ competitionRuns: corrupted }), /不一致|总分/)
    for (const mutate of [
      (report) => { delete report.sections },
      (report) => { report.rankBasis = 'sample' },
      (report) => { report.opponents[0].age = 17.5 },
      (report) => { report.userRank = 1.5 },
      (report) => { report.sections[0].peerMean = '20' },
    ]) {
      const malformed = structuredClone(competitionRuns)
      mutate(malformed[0].report)
      assert.throws(() => prepareCompetitionRestore({ competitionRuns: malformed }), /备份模拟/)
    }
    assert.equal((await commands.list_competition_runs()).items.length, 1)
    await restoreBackupCompetitionRuns(conn, prepareCompetitionRestore({ competitionRuns }))
    const restored = (await commands.list_competition_runs()).items[0]
    assert.deepEqual((await commands.get_competition_run({ id: restored.id })).report, original.report)
    assert.deepEqual(await commands.create_competition_run({ requestId: 'competition-backup', input: DEFAULT_COMPETITION_INPUT }), await commands.get_competition_run({ id: restored.id }))
    await restoreBackupCompetitionRuns(conn, prepareCompetitionRestore({ groups: [] }))
    assert.equal((await commands.list_competition_runs()).items.length, 0)
  } finally { await conn.end() }
})

test('competition metadata classifies writes and notifications separately from reads', () => {
  assert.ok(READ_COMMAND_NAMES.includes('list_competition_runs'))
  assert.ok(READ_COMMAND_NAMES.includes('get_competition_run'))
  assert.ok(!READ_COMMAND_NAMES.includes('create_competition_run'))
  assert.ok(RETRYABLE_COMMAND_NAMES.includes('create_competition_run'))
  assert.ok(changeResourcesForCommand('create_competition_run').some((resource) => resource.name === 'competition'))
  assert.ok(!changeResourcesForCommand('create_competition_run').some((resource) => resource.name === 'operations'))
  assert.deepEqual(changeResourcesForCommand('get_competition_run'), [])
})

test('large competition estimates keep bounded snapshots through backup restore', async () => {
  const { conn, commands } = await fixture()
  try {
    const input = structuredClone(DEFAULT_COMPETITION_INPUT)
    input.population.size = 5_000_000
    const original = await commands.create_competition_run({ requestId: 'competition-large', input })
    assert.equal(original.report.exact, false)
    const competitionRuns = await loadBackupCompetitionRuns(conn)
    await restoreBackupCompetitionRuns(conn, prepareCompetitionRestore({ competitionRuns }))
    const restored = (await commands.list_competition_runs()).items[0]
    assert.deepEqual((await commands.get_competition_run({ id: restored.id })).report, original.report)
    assert.equal(original.report.opponents.length, 4000)
  } finally { await conn.end() }
})

function legacyCompetitionBackup() {
  // 中文注释：手写 v1 存量快照，不能用当前引擎生成，否则无法验证旧阈值的兼容性。
  const input = normalizeCompetitionInput({
    title: '旧版 4001 人模拟', seed: 'legacy-competition-v1', totalOnly: false,
    sections: [{ id: 'legacy-section', name: '总卷', score: 70, maxScore: 100, step: 1 }],
    population: {
      scope: 'custom', size: 4001, meanRate: 0.6, spread: 0, correlation: 0.6, volatility: 0,
      ageMin: 17, ageMax: 17, femaleRatio: 0.5, occupations: ['学生'],
      surnames: ['林', '周'], givenNames: ['予安', '明远'],
    },
  })
  const report = {
    input, modelVersion: 'competition-factor-v1', exact: false, rankBasis: 'sample', populationSize: 4001,
    sampleSize: 4000, userTotal: 70, maxTotal: 100, userRank: 1, rankInterval: [1, 5], ties: 0,
    percentile: 100, meanTotal: 60, medianTotal: 60,
    opponents: Array.from({ length: 4000 }, (_, index) => ({
      id: `opponent-${index + 1}`, name: index % 2 ? '林予安' : '周明远', gender: index % 2 ? '女' : '男',
      age: 17, occupation: '学生', total: 60, rank: 2, sectionScores: { 'legacy-section': 60 },
    })),
    sections: [{
      id: 'legacy-section', name: '总卷', score: 70, maxScore: 100, rank: 1, rankInterval: [1, 5],
      mean: 60, median: 60, percentile: 100, peerMean: 60, gapToPeers: -10, recoverableScore: 0,
      suggestion: '本次该部分高于相近总分对手均值。',
    }],
  }
  return {
    requestId: 'legacy-competition-request', requestHash: createHash('sha256').update(JSON.stringify(input)).digest('hex'),
    createdAt: '2026-10-24T00:00:00.000Z', report,
  }
}

test('v1 sampled reports restore at the legacy threshold without regeneration or unique name requirements', async () => {
  const { conn, commands } = await fixture()
  try {
    const legacy = legacyCompetitionBackup()
    const prepared = prepareCompetitionRestore({ competitionRuns: [legacy] })
    await restoreBackupCompetitionRuns(conn, prepared)
    const saved = (await commands.list_competition_runs()).items[0]
    assert.deepEqual((await commands.get_competition_run({ id: saved.id })).report, legacy.report)
    const unknownVersion = structuredClone(legacy)
    unknownVersion.report.modelVersion = 'competition-factor-v999'
    assert.throws(() => prepareCompetitionRestore({ competitionRuns: [unknownVersion] }), /模型版本不支持/)
    const wrongThreshold = structuredClone(legacy)
    wrongThreshold.report.modelVersion = 'competition-factor-v2'
    assert.throws(() => prepareCompetitionRestore({ competitionRuns: [wrongThreshold] }), /快照结构/)
  } finally { await conn.end() }
})

test('5001-person v2 competition preserves 5000 unique opponents within snapshot capacity', async () => {
  const { conn, commands } = await fixture()
  try {
    const input = structuredClone(DEFAULT_COMPETITION_INPUT)
    input.population.scope = 'custom'
    input.population.size = 5001
    const original = await commands.create_competition_run({ requestId: 'competition-5000-opponents', input })
    assert.equal(original.report.modelVersion, 'competition-factor-v2')
    assert.equal(original.report.exact, true)
    assert.equal(original.report.opponents.length, 5000)
    assert.equal(new Set(original.report.opponents.map((opponent) => opponent.name)).size, 5000)
    assert.ok(Buffer.byteLength(JSON.stringify(original.report), 'utf8') < COMPETITION_REPORT_MAX_BYTES)
    const competitionRuns = await loadBackupCompetitionRuns(conn)
    await restoreBackupCompetitionRuns(conn, prepareCompetitionRestore({ competitionRuns }))
    const restored = (await commands.list_competition_runs()).items[0]
    assert.deepEqual((await commands.get_competition_run({ id: restored.id })).report, original.report)
  } finally { await conn.end() }
})

test('fractional competition totals preserve zero and full scores through backup restoration', async () => {
  const { conn, commands } = await fixture()
  try {
    for (const [index, maxima] of [[0.1, 0.2], [0.1, 0.7], [0.001, 0.002]].entries()) {
      for (const full of [false, true]) {
        const input = {
          seed: 'fractional-static',
          sections: maxima.map((maxScore, section) => ({ id: `s${section}`, maxScore, score: full ? maxScore : 0, step: 0.001 })),
          population: { size: 2, meanRate: full ? 1 : 0, spread: 0, volatility: 0 },
        }
        const original = await commands.create_competition_run({ requestId: `fractional-static-${index}-${full}`, input })
        assert.equal(original.report.userTotal, full ? original.report.maxTotal : 0)
        const competitionRuns = await loadBackupCompetitionRuns(conn)
        await restoreBackupCompetitionRuns(conn, prepareCompetitionRestore({ competitionRuns }))
        const restored = await commands.get_competition_run({ id: (await commands.list_competition_runs()).items[0].id })
        assert.deepEqual(restored.report, original.report)
        for (const mutate of [
          (report) => { report.maxTotal += 0.001 },
          (report) => { report.opponents[0].total += 0.001 },
          (report) => { report.opponents[0].sectionScores.s0 = maxima[0] + 0.001 },
          (report) => { report.opponents[0].sectionScores.s0 = -0.001 },
        ]) {
          const malformed = structuredClone(competitionRuns)
          mutate(malformed.at(-1).report)
          assert.throws(() => prepareCompetitionRestore({ competitionRuns: malformed }), /备份模拟/)
        }
      }
    }
  } finally { await conn.end() }
})