function positiveInteger(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  const candidate = value === undefined ? fallback : value
  if (!['number', 'string'].includes(typeof candidate) || candidate === '') throw new Error('趋势查询参数不正确')
  const number = Number(candidate)
  if (!Number.isSafeInteger(number) || number < 1 || number > maximum) throw new Error('趋势查询参数不正确')
  return number
}

function trendRound(row) {
  const round = { runId: Number(row.run_id), round: Number(row.round_number), title: row.title,
    createdAt: new Date(Number(row.created_at_ms)).toISOString(), ...JSON.parse(row.summary_json) }
  if (row.opponent_json) {
    const person = typeof row.opponent_json === 'string' ? JSON.parse(row.opponent_json) : row.opponent_json
    if (person) round.opponent = { id: person.id, name: person.name, gender: person.gender, age: person.age,
      occupation: person.occupation, total: person.total, rank: person.rank, sectionScores: person.sectionScores }
  }
  return round
}

export function createCompetitionTrendReader(ctx) {
  const read = ctx.withConfiguredReadConn ?? ctx.withConfiguredConn
  return (payload) => read(async (conn) => {
    const runId = positiveInteger(payload.runId)
    const limit = positiveInteger(payload.limit, 30, 50)
    const beforeRound = payload.beforeRound === undefined ? null : positiveInteger(payload.beforeRound)
    const opponentId = payload.opponentId
    if (opponentId !== undefined && (typeof opponentId !== 'string' || !/^[A-Za-z0-9._:-]{1,120}$/.test(opponentId))) throw new Error('追踪对手编号不正确')
    const [anchors] = await conn.execute(`SELECT t.run_id, t.cohort_uid${opponentId === undefined ? '' : ', t.opponent_indexes_json'}
      FROM competition_runs r LEFT JOIN competition_trend_runs t ON t.run_id = r.id
      WHERE r.id = ? AND r.deleted_at_ms IS NULL LIMIT 1`, [runId])
    const anchor = anchors[0]
    if (!anchor) throw new Error('模拟记录不存在或已删除')
    if (!anchor.run_id) throw new Error('模拟趋势索引缺失，请重新启动应用完成迁移')
    if (opponentId !== undefined && !Object.hasOwn(JSON.parse(anchor.opponent_indexes_json), opponentId)) throw new Error('该对手不属于当前模拟群体')
    const cohortId = anchor.cohort_uid ?? null
    const condition = cohortId === null ? 't.run_id = ?' : 't.cohort_uid = ? AND t.run_id <= ?'
    const groupParams = cohortId === null ? [runId] : [cohortId, runId]
    const active = `FROM competition_trend_runs t INNER JOIN competition_runs r ON r.id = t.run_id
      WHERE ${condition} AND r.deleted_at_ms IS NULL`
    const [counts] = await conn.execute(`SELECT COUNT(DISTINCT t.round_number) AS total_rounds, MIN(t.round_number) AS first_round ${active}`, groupParams)
    const latest = cohortId === null ? [{ latest_run_id: runId }]
      : (await conn.execute('SELECT latest_run_id FROM competition_cohorts WHERE cohort_uid = ? LIMIT 1', [cohortId]))[0]
    const path = opponentId === undefined ? null : `$.${JSON.stringify(opponentId)}`
    const opponentSql = opponentId === undefined ? 'NULL AS opponent_json'
      : `CASE WHEN JSON_EXTRACT(t.opponent_indexes_json, ?) IS NULL THEN NULL
        ELSE JSON_EXTRACT(r.report_json, CONCAT('$.opponents[', JSON_EXTRACT(t.opponent_indexes_json, ?), ']')) END AS opponent_json`
    const columns = `t.run_id, t.round_number, t.summary_json, r.title, r.created_at_ms, ${opponentSql}`
    const personParams = opponentId === undefined ? [] : [path, path]
    const pageParams = beforeRound === null ? groupParams : [...groupParams, beforeRound]
    // 同轮按来源报告截止点选择最新修正；只读取索引摘要，追踪时由数据库投影单个人物。
    const [rows] = await conn.execute(`SELECT ${columns} FROM competition_trend_runs t
      INNER JOIN competition_runs r ON r.id = t.run_id
      INNER JOIN (SELECT MAX(t.run_id) AS selected_run_id ${active}${beforeRound === null ? '' : ' AND t.round_number < ?'}
        GROUP BY t.round_number ORDER BY t.round_number DESC LIMIT ?) selected ON selected.selected_run_id = t.run_id
      ORDER BY t.round_number DESC`, [...personParams, ...pageParams, limit + 1])
    const [first] = await conn.execute(`SELECT ${columns} FROM competition_trend_runs t INNER JOIN competition_runs r ON r.id = t.run_id
      INNER JOIN (SELECT MAX(t.run_id) AS selected_run_id ${active} GROUP BY t.round_number
        ORDER BY t.round_number ASC LIMIT 1) selected ON selected.selected_run_id = t.run_id`, [...personParams, ...groupParams])
    const page = rows.slice(0, limit)
    return { cohortId, anchorRunId: runId, latestRunId: latest[0]?.latest_run_id == null ? null : Number(latest[0].latest_run_id),
      rounds: page.map(trendRound).reverse(), totalRounds: Number(counts[0]?.total_rounds ?? 0),
      baselineAvailable: Number(counts[0]?.first_round) === 1, baseline: first[0] ? trendRound(first[0]) : null,
      hasMore: rows.length > limit, nextBeforeRound: rows.length > limit ? Number(page[page.length - 1].round_number) : null }
  })
}