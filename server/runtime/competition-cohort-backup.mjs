import { normalizeEvolutionConfig } from '../../shared/competitionEvolution.mjs'
import { competitionReference } from './competition-evolution-backup.mjs'
import { loadBackupCompetitionRuns } from './competition-backup.mjs'
import { updateColumnById } from '../utils/sql-batch.mjs'

export async function loadBackupCompetitionData(conn) {
  const competitionRuns = await loadBackupCompetitionRuns(conn)
  const [rows] = await conn.query(`SELECT c.cohort_uid, c.revision, c.config_json, c.created_at_ms,
    root.request_id AS root_request_id, latest.request_id AS latest_request_id
    FROM competition_cohorts c
    LEFT JOIN competition_runs root ON root.id = c.root_run_id AND root.deleted_at_ms IS NULL
    LEFT JOIN competition_runs latest ON latest.id = c.latest_run_id AND latest.deleted_at_ms IS NULL
    ORDER BY c.created_at_ms ASC, c.cohort_uid ASC`)
  return {
    competitionRuns,
    competitionCohorts: rows.map((row) => ({
      id: row.cohort_uid, revision: Number(row.revision), rootRequestId: row.root_request_id ?? null,
      latestRequestId: row.latest_request_id ?? null, config: JSON.parse(row.config_json),
      createdAt: new Date(Number(row.created_at_ms)).toISOString(),
    })),
  }
}

export function prepareCompetitionCohorts(backup, preparedRuns) {
  const list = backup.competitionCohorts ?? []
  if (!Array.isArray(list)) throw new Error('备份模拟群体集合格式不正确')
  const reports = new Map(preparedRuns.map((row) => [row[0], JSON.parse(row[8])]))
  const seen = new Set()
  const roots = new Set()
  const latest = new Set()
  const prepared = list.map((source) => {
    if (!source || !competitionReference(source.id) || seen.has(source.id)
      || !Number.isSafeInteger(source.revision) || source.revision < 1
      || !['rootRequestId', 'latestRequestId'].every((key) => source[key] === null || (competitionReference(source[key]) && reports.has(source[key])))) throw new Error('备份模拟群体引用不正确')
    if ((source.rootRequestId && roots.has(source.rootRequestId)) || (source.latestRequestId && latest.has(source.latestRequestId))) throw new Error('备份模拟群体存在重复关联')
    seen.add(source.id)
    if (source.rootRequestId) roots.add(source.rootRequestId)
    if (source.latestRequestId) latest.add(source.latestRequestId)
    const config = normalizeEvolutionConfig(source.config)
    const current = reports.get(source.latestRequestId)
    if (current && (current.evolution?.cohortId !== source.id || current.evolution.round > source.revision
      || JSON.stringify(current.evolution.config) !== JSON.stringify(config))) throw new Error('备份模拟最新轮次与群体配置不一致')
    const createdAtMs = typeof source.createdAt === 'string' ? Date.parse(source.createdAt) : NaN
    if (!Number.isFinite(createdAtMs) || createdAtMs < 0) throw new Error('备份模拟群体时间不正确')
    return { ...source, config, createdAtMs }
  })
  const cohorts = new Map(prepared.map((row) => [row.id, row]))
  for (const report of reports.values()) {
    if (report.evolution && !seen.has(report.evolution.cohortId)) throw new Error('备份模拟轮次缺少关联群体')
    if (report.evolution) {
      const cohort = cohorts.get(report.evolution.cohortId)
      if (report.evolution.round > cohort.revision || JSON.stringify(report.evolution.config) !== JSON.stringify(cohort.config)) throw new Error('备份模拟历史轮次与群体配置不一致')
    }
  }
  return prepared
}

export async function restoreBackupCompetitionCohorts(conn, prepared) {
  const [runs] = await conn.query('SELECT id, request_id FROM competition_runs WHERE deleted_at_ms IS NULL')
  const ids = new Map(runs.map((row) => [row.request_id, Number(row.id)]))
  if (!prepared.length) return
  await conn.query(`INSERT INTO competition_cohorts
    (cohort_uid, root_run_id, latest_run_id, revision, config_json, created_at_ms) VALUES ?`, [prepared.map((row) => [
    row.id, row.rootRequestId === null ? null : ids.get(row.rootRequestId), row.latestRequestId === null ? null : ids.get(row.latestRequestId),
    row.revision, JSON.stringify(row.config), row.createdAtMs,
  ])])
  await updateColumnById(conn, { table: 'competition_trend_runs', column: 'cohort_uid', idColumn: 'run_id',
    entries: prepared.filter((row) => row.rootRequestId !== null).map((row) => [ids.get(row.rootRequestId), row.id]) })
}