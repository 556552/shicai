import { advanceCompetition, normalizeEvolutionConfig } from '../../shared/competitionEvolution.mjs'
import { compareCompetitionReport } from '../../shared/competitionComparison.mjs'
import { normalizeCompetitionInput } from '../../shared/competition.mjs'
import { competitionHash, competitionRequestId, insertCompetitionRun, loadCompetitionRequest, loadCompetitionSource, prepareCompetitionRun } from './competition-storage.mjs'

function conflict(latestRunId) {
  const error = new Error(latestRunId == null ? '该群体最新报告已删除，请新建竞争群体' : '该群体已有更新的报告，请打开最新轮次后继续')
  error.statusCode = 409
  error.code = 'COMPETITION_ROUND_CONFLICT'
  error.details = { latestRunId: latestRunId == null ? null : Number(latestRunId) }
  return error
}

function cohortId(requestId) {
  const hash = competitionHash(requestId).slice(0, 32)
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}`
}

async function findCohort(conn, source) {
  const report = source.deleted_at_ms === null ? JSON.parse(source.report_json) : null
  const [rows] = report?.evolution?.cohortId
    ? await conn.execute('SELECT * FROM competition_cohorts WHERE cohort_uid = ? LIMIT 1', [report.evolution.cohortId])
    : await conn.execute('SELECT * FROM competition_cohorts WHERE root_run_id = ? LIMIT 1', [source.id])
  return rows[0] ?? null
}

export function createCompetitionRoundOperations(ctx) {
  const read = ctx.withConfiguredReadConn ?? ctx.withConfiguredConn

  async function mutate(payload, operation) {
    const sourceId = operation === 'advance' ? payload.previousRunId : payload.sourceRunId
    const requestId = competitionRequestId(payload.requestId)
    const input = normalizeCompetitionInput(payload.input)
    const source = await read((conn) => loadCompetitionSource(conn, sourceId))
    const previousConfig = JSON.parse(source.report_json)?.evolution?.config
    let receiptConfig
    if (operation === 'advance' && payload.config === undefined && !previousConfig) {
      const [receipts] = await read((conn) => conn.execute('SELECT report_json FROM competition_runs WHERE request_id = ? AND deleted_at_ms IS NULL LIMIT 1', [requestId]))
      receiptConfig = receipts[0] ? JSON.parse(receipts[0].report_json)?.evolution?.config : undefined
    }
    const config = operation === 'advance'
      ? normalizeEvolutionConfig(payload.config ?? previousConfig ?? receiptConfig)
      : null
    const intervalDays = operation === 'advance' ? Number(payload.intervalDays ?? 7) : null
    if (operation === 'advance' && (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 365)) throw new Error('考试间隔必须为 1-365 天')
    const receipt = operation === 'advance'
      ? { operation, previousRequestId: source.request_id, input, intervalDays, config }
      : { operation, sourceRequestId: source.request_id, input }
    const hash = competitionHash(receipt)
    const previous = await read((conn) => loadCompetitionRequest(conn, requestId, hash))
    if (previous) return previous
    if (source.deleted_at_ms !== null) throw new Error('模拟记录不存在或已删除')
    const prior = JSON.parse(source.report_json)
    const cohort = await read((conn) => findCohort(conn, source))
    if (prior.evolution && !cohort) throw new Error('竞争群体状态缺失，无法继续推进，请新建群体')
    if (cohort && Number(cohort.latest_run_id) !== Number(source.id)) throw conflict(cohort.latest_run_id)
    if (cohort && operation === 'advance' && competitionHash(JSON.parse(cohort.config_json)) !== competitionHash(config)) throw new Error('同一群体的演化规则已固定，请沿用原配置或创建新群体')
    const uid = cohort?.cohort_uid ?? cohortId(source.request_id)
    const report = operation === 'advance'
      ? advanceCompetition(prior, input, { cohortId: uid, round: (prior.evolution?.round ?? 1) + 1, intervalDays, config })
      : compareCompetitionReport(prior, input)
    if (operation === 'advance') report.evolution = { ...report.evolution, operation, previousRequestId: source.request_id }
    else {
      report.comparison = { sourceRequestId: source.request_id }
      if (report.evolution) report.evolution = { ...report.evolution, operation, previousRequestId: source.request_id }
    }
    const prepared = prepareCompetitionRun(report)

    // 中文注释：随机计算在租约外；短事务只保存快照并用版本和最新指针阻止并发多推进。
    return ctx.withConfiguredConn(async (conn) => {
      const saved = await loadCompetitionRequest(conn, requestId, hash)
      if (saved) return saved
      await conn.beginTransaction()
      try {
        const lockedSource = await loadCompetitionSource(conn, source.id, true)
        if (lockedSource.deleted_at_ms !== null) throw new Error('模拟记录不存在或已删除')
        if (operation === 'advance' && !cohort) {
          await conn.execute(`INSERT INTO competition_cohorts
            (cohort_uid, root_run_id, latest_run_id, revision, config_json, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)`,
          [uid, source.id, source.id, 1, JSON.stringify(config), Date.now()])
          await conn.execute('UPDATE competition_trend_runs SET cohort_uid = ? WHERE run_id = ?', [uid, source.id])
        }
        if (cohort || operation === 'advance') {
          const [claimed] = await conn.execute(`UPDATE competition_cohorts SET revision = revision + 1
            WHERE cohort_uid = ? AND latest_run_id = ? AND revision = ?`, [uid, source.id, cohort?.revision ?? 1])
          if (!Number(claimed.affectedRows)) throw conflict(cohort?.latest_run_id ?? source.id)
        }
        const result = await insertCompetitionRun(conn, requestId, hash, report, prepared)
        if (cohort || operation === 'advance') await conn.execute('UPDATE competition_cohorts SET latest_run_id = ? WHERE cohort_uid = ?', [result.id, uid])
        await conn.commit()
        return result
      } catch (error) {
        await conn.rollback()
        const existing = await loadCompetitionRequest(conn, requestId, hash)
        if (existing) return existing
        if (error?.code === 'ER_DUP_ENTRY' || error?.code === 'COMPETITION_ROUND_CONFLICT') {
          const latest = await findCohort(conn, source)
          throw conflict(latest ? latest.latest_run_id : source.id)
        }
        throw error
      }
    })
  }

  return {
    advance: (payload) => mutate(payload, 'advance'),
    compare: (payload) => mutate(payload, 'compare'),
    load: (payload) => read(async (conn) => {
      const source = await loadCompetitionSource(conn, payload.runId)
      if (source.deleted_at_ms !== null) throw new Error('模拟记录不存在或已删除')
      const cohort = await findCohort(conn, source)
      if (JSON.parse(source.report_json).evolution && !cohort) throw new Error('竞争群体状态缺失，无法继续推进，请新建群体')
      if (!cohort) return { cohortId: null, latestRunId: Number(source.id), revision: 1, round: 1, config: null }
      if (cohort.latest_run_id === null) throw conflict(null)
      const latest = await loadCompetitionSource(conn, cohort.latest_run_id)
      const report = latest.deleted_at_ms === null ? JSON.parse(latest.report_json) : null
      return { cohortId: cohort.cohort_uid, latestRunId: Number(cohort.latest_run_id), revision: Number(cohort.revision), round: report?.evolution?.round ?? Number(cohort.revision), config: JSON.parse(cohort.config_json) }
    }),
  }
}