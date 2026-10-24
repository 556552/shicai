import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { DEFAULT_COMPETITION_INPUT } from '../../shared/competition.mjs'
import { READ_COMMAND_NAMES, RETRYABLE_COMMAND_NAMES } from '../../shared/commandMetadata.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createCompetitionSchema } from '../runtime/competition-schema.mjs'
import { loadBackupCompetitionRuns, prepareCompetitionRestore, restoreBackupCompetitionRuns } from '../runtime/competition-backup.mjs'
import { changeResourcesForCommand } from '../runtime/change-events.mjs'
import { createCompetitionRepository } from './competition.repository.mjs'

async function fixture() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await createCompetitionSchema(conn)
  const commands = createCompetitionRepository({ withConfiguredConn: (handler) => handler(conn) })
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