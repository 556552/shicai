import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { DEFAULT_COMPETITION_INPUT, generateCompetition } from '../../shared/competition.mjs'
import { advanceCompetition } from '../../shared/competitionEvolution.mjs'
import { compareCompetitionReport } from '../../shared/competitionComparison.mjs'
import { prepareCompetitionRun } from './competition-storage.mjs'
import { computeCompetitionRunAsync } from './competition-worker-client.mjs'
import { createCompetitionRepository } from '../domain/competition.repository.mjs'

function assertEquivalent(actual, report) {
  const expected = prepareCompetitionRun(report)
  assert.ok(actual.prepared.reportJson === expected.reportJson, '持久化快照字节与原算法一致')
  assert.deepEqual(actual.prepared.trend, expected.trend)
  assert.ok(JSON.stringify(actual.report) === expected.reportJson, '工作线程结果与持久化快照一致（JSON统一负零）')
  assert.ok(Number.isFinite(actual.prepared.createdAtMs))
}

test('worker create, advance and correction preserve seeds, events and exact snapshot bytes', async () => {
  for (const size of [2, 60, 5001, 5000000]) {
    const input = { ...DEFAULT_COMPETITION_INPUT, seed: `worker-equivalence-${size}`,
      population: { ...DEFAULT_COMPETITION_INPUT.population, size } }
    const original = generateCompetition(input)
    assertEquivalent(await computeCompetitionRunAsync({ operation: 'create', input }), original)
    const options = { cohortId: 'worker-test-cohort', round: 2, intervalDays: 14 }
    const advanced = advanceCompetition(original, input, options)
    advanced.evolution = { ...advanced.evolution, operation: 'advance', previousRequestId: 'baseline' }
    assertEquivalent(await computeCompetitionRunAsync({ operation: 'advance', input,
      previousReportJson: JSON.stringify(original), options, previousRequestId: 'baseline' }), advanced)
    const correctedInput = { ...input, sections: input.sections.map((section) => ({ ...section, score: section.maxScore })) }
    const corrected = compareCompetitionReport(advanced, correctedInput)
    corrected.comparison = { sourceRequestId: 'round-two' }
    corrected.evolution = { ...corrected.evolution, operation: 'compare', previousRequestId: 'round-two' }
    assertEquivalent(await computeCompetitionRunAsync({ operation: 'compare', input: correctedInput,
      previousReportJson: JSON.stringify(advanced), previousRequestId: 'round-two' }), corrected)
  }
})

test('competition creation yields the event loop before requesting a write lease', async () => {
  let ticked = false
  let readActive = false
  const commands = createCompetitionRepository({
    withConfiguredReadConn: async (handler) => {
      readActive = true
      const result = await handler({ execute: async () => [[]] })
      readActive = false
      setImmediate(() => { ticked = true })
      return result
    },
    withConfiguredConn: async () => {
      assert.equal(readActive, false)
      assert.equal(ticked, true, '同步计算会在事件循环获得执行机会之前进入写租约')
      throw new Error('stop before persistence')
    },
  })
  await assert.rejects(commands.create_competition_run({ requestId: 'worker-yield-regression',
    input: { ...DEFAULT_COMPETITION_INPUT, population: { ...DEFAULT_COMPETITION_INPUT.population, size: 5001 } },
  }), /stop before persistence/)
})

test('worker validation errors leave later jobs usable', async () => {
  await assert.rejects(computeCompetitionRunAsync({ operation: 'create', input: {} }), /成绩/)
  const result = await computeCompetitionRunAsync({ operation: 'create', input: DEFAULT_COMPETITION_INPUT })
  assert.equal(result.report.opponents.length, 59)
})

test('desktop bundles include the competition worker at the runtime URL', async () => {
  const [bundle, tauri, apple] = await Promise.all([
    readFile(new URL('../../scripts/bundle-local-service.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
    readFile(new URL('../../apple-client/project.yml', import.meta.url), 'utf8'),
  ])
  assert.ok(bundle.includes("'server/runtime/competition-worker.mjs'"))
  assert.equal(JSON.parse(tauri).bundle.resources['resources/competition-worker.mjs'], 'competition-worker.mjs')
  assert.ok(apple.includes('$(UNLOCALIZED_RESOURCES_FOLDER_PATH)/competition-worker.mjs'))
})