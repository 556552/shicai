import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

const url = new URL('./competition-rounds.mjs', import.meta.url)
const source = process.env.PERF_TEST_BASELINE ? execFileSync('git', ['show', 'HEAD:server/runtime/competition-rounds.mjs'], { encoding: 'utf8' })
  .replace(/from '(\.\.?\/[^']+)'/g, (_match, relative) => `from '${new URL(relative, url).href}'`) : null
const { createCompetitionRoundOperations } = await import(source ? `data:text/javascript;base64,${Buffer.from(source).toString('base64')}` : url.href)

test('cohort state uses the small trend projection and reuses the latest source', async () => {
  let reportReads = 0, sourceReads = 0
  const config = { growthRate: 1 }
  const report = { evolution: { cohortId: 'cohort-test', round: 2 }, opponents: Array(5000).fill({ name: 'fixture', text: 'x'.repeat(400) }) }
  const conn = { execute: async (sql) => {
    if (sql.includes('competition_cohorts')) return [[{ cohort_uid: 'cohort-test', latest_run_id: 1, revision: 2, config_json: JSON.stringify(config) }]]
    sourceReads++
    if (sql.includes('report_json')) reportReads++
    return [[{ id: 1, deleted_at_ms: null, cohort_uid: 'cohort-test', round_number: 2, report_json: JSON.stringify(report) }]]
  } }
  const operations = createCompetitionRoundOperations({ withConfiguredReadConn: (callback) => callback(conn) })
  const result = await operations.load({ runId: 1 })
  assert.deepEqual(result, { cohortId: 'cohort-test', latestRunId: 1, revision: 2, round: 2, config })
  assert.equal(reportReads, 0)
  assert.equal(sourceReads, 1)
})