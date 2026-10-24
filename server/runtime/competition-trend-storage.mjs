// 中文注释：趋势只保存用户小摘要和人物位置索引；人物成绩仍以不可变报告为唯一事实来源。
export function prepareCompetitionTrend(report) {
  const summary = {
    userTotal: report.userTotal, userRank: report.userRank, rankInterval: report.rankInterval,
    maxTotal: report.maxTotal, exact: report.exact, populationSize: report.populationSize, sampleSize: report.sampleSize,
    sections: report.input.sections.map(({ id, name, maxScore, score }) => ({ id, name, maxScore, score })),
  }
  return {
    cohortId: report.evolution?.cohortId ?? null, round: report.evolution?.round ?? 1,
    summaryJson: JSON.stringify(summary),
    opponentIndexesJson: JSON.stringify(Object.fromEntries(report.opponents.map((person, index) => [person.id, index]))),
  }
}

export async function insertCompetitionTrend(conn, runId, prepared) {
  await conn.execute(`INSERT INTO competition_trend_runs
    (run_id, cohort_uid, round_number, summary_json, opponent_indexes_json) VALUES (?, ?, ?, ?, ?)`,
  [runId, prepared.cohortId, prepared.round, prepared.summaryJson, prepared.opponentIndexesJson])
}

export async function rebuildCompetitionTrends(conn) {
  await conn.query('DELETE FROM competition_trend_runs')
  let afterId = 0
  while (true) {
    // 每批最多两份快照（8 MiB）；旧数据与完整恢复共用重建逻辑，不把大报告全部放入内存。
    const [rows] = await conn.execute(`SELECT id, report_json FROM competition_runs
      WHERE deleted_at_ms IS NULL AND id > ? ORDER BY id ASC LIMIT 2`, [afterId])
    if (!rows.length) break
    const values = rows.map((row) => {
      const prepared = prepareCompetitionTrend(JSON.parse(row.report_json))
      return [Number(row.id), prepared.cohortId, prepared.round, prepared.summaryJson, prepared.opponentIndexesJson]
    })
    await conn.query(`INSERT INTO competition_trend_runs
      (run_id, cohort_uid, round_number, summary_json, opponent_indexes_json) VALUES ?`, [values])
    afterId = Number(rows[rows.length - 1].id)
  }
  // 首轮报告没有 evolution 字段，通过群体根引用补上归属；不存在的已删除基线不重建。
  const [roots] = await conn.query('SELECT root_run_id, cohort_uid FROM competition_cohorts WHERE root_run_id IS NOT NULL')
  if (roots.length) {
    const { updateColumnById } = await import('../utils/sql-batch.mjs')
    await updateColumnById(conn, { table: 'competition_trend_runs', column: 'cohort_uid', idColumn: 'run_id', entries: roots.map((row) => [row.root_run_id, row.cohort_uid]) })
  }
}