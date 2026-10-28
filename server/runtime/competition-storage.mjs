import { createHash } from 'node:crypto'
import { COMPETITION_REPORT_MAX_BYTES, competitionRunFromRow } from './competition-backup.mjs'
import { insertCompetitionTrend, prepareCompetitionTrend } from './competition-trend-storage.mjs'

export const COMPETITION_RUN_COLUMNS = 'id, request_id, request_hash, report_json, created_at_ms, deleted_at_ms'
export const competitionHash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export function competitionRequestId(value) {
  const requestId = `${value ?? ''}`.trim()
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(requestId)) throw new Error('模拟请求编号格式不正确')
  return requestId
}

export async function loadCompetitionRequest(conn, requestId, hash) {
  const [rows] = await conn.execute(`SELECT ${COMPETITION_RUN_COLUMNS} FROM competition_runs WHERE request_id = ? LIMIT 1`, [requestId])
  const row = rows[0]
  if (!row) return null
  if (row.request_hash !== hash) throw new Error('同一请求标识不能用于不同的模拟成绩或配置')
  if (row.deleted_at_ms !== null) throw new Error('该模拟记录已删除，请使用新的请求标识')
  return competitionRunFromRow(row)
}

export async function loadCompetitionSource(conn, rawId, lock = false) {
  const id = Number(rawId)
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('模拟记录 ID 不正确')
  const [rows] = await conn.execute(`SELECT ${COMPETITION_RUN_COLUMNS} FROM competition_runs WHERE id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [id])
  if (!rows[0]) throw new Error('模拟记录不存在或已删除')
  return rows[0]
}

// 群体状态只需趋势投影中的轮次和归属，不搬运数 MiB 的人物快照。
export async function loadCompetitionSourceSummary(conn, rawId) {
  const id = Number(rawId)
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('模拟记录 ID 不正确')
  const [[row]] = await conn.execute(`SELECT r.id, r.deleted_at_ms, t.cohort_uid, t.round_number
    FROM competition_runs r LEFT JOIN competition_trend_runs t ON t.run_id = r.id WHERE r.id = ? LIMIT 1`, [id])
  if (!row) throw new Error('模拟记录不存在或已删除')
  if (row.round_number != null || row.deleted_at_ms !== null) return row
  // 兼容尚未补齐投影的旧快照；正常创建和恢复都会同步生成投影。
  const source = await loadCompetitionSource(conn, id)
  const report = JSON.parse(source.report_json)
  return { ...row, cohort_uid: report.evolution?.cohortId ?? null, round_number: report.evolution?.round ?? 1 }
}

export function prepareCompetitionRun(report) {
  const reportJson = JSON.stringify(report)
  if (Buffer.byteLength(reportJson, 'utf8') > COMPETITION_REPORT_MAX_BYTES) throw new Error('模拟结果超过保存容量，请减少分部或个人资料配置')
  return { reportJson, createdAtMs: Date.now(), trend: prepareCompetitionTrend(report) }
}

export async function insertCompetitionRun(conn, requestId, hash, report, prepared = prepareCompetitionRun(report)) {
  const { reportJson, createdAtMs } = prepared
  const [result] = await conn.execute(
    `INSERT INTO competition_runs
     (request_id, request_hash, title, population_size, user_total, max_total, user_rank,
      is_exact, report_json, created_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [requestId, hash, report.input.title, report.populationSize, report.userTotal, report.maxTotal,
      report.userRank, report.exact ? 1 : 0, reportJson, createdAtMs],
  )
  await insertCompetitionTrend(conn, result.insertId, prepared.trend)
  return competitionRunFromRow({ id: result.insertId, created_at_ms: createdAtMs, report_json: reportJson })
}