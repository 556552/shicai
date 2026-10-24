const round = (value) => Math.round(value * 1e6) / 1e6

function pointFor(source, sectionId) {
  const section = sectionId ? source.sections.find((item) => item.id === sectionId) : null
  if (sectionId && !section) return null
  const userScore = section ? section.score : source.userTotal
  const maxScore = section ? section.maxScore : source.maxTotal
  if (!Number.isFinite(userScore) || !Number.isFinite(maxScore) || maxScore <= 0) return null
  const opponentScore = source.opponent ? (section ? source.opponent.sectionScores[sectionId] : source.opponent.total) : null
  return {
    runId: source.runId, round: source.round, title: source.title, createdAt: source.createdAt,
    maxScore, userScore, userRank: source.userRank, userRankInterval: source.rankInterval,
    opponentScore: Number.isFinite(opponentScore) ? opponentScore : null,
    opponentRank: source.opponent?.rank ?? null,
  }
}

function statistics(points, scoreKey, rankKey, baseline) {
  const available = points.filter((point) => Number.isFinite(point[scoreKey]) && Number.isFinite(point[rankKey]))
  if (!available.length) return null
  const scores = available.map((point) => point[scoreKey])
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length
  const variance = scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / scores.length
  const first = baseline && baseline.round <= available[0].round
    && Number.isFinite(baseline[scoreKey]) && Number.isFinite(baseline[rankKey]) ? baseline : available[0]
  const latest = available[available.length - 1]
  const changes = []
  // 中文注释：删除和分页缺口不能伪装成一次相邻考试；稳定性只描述实际载入的窗口。
  for (let index = 1; index < available.length; index += 1) {
    if (available[index].round === available[index - 1].round + 1) changes.push(round(available[index][scoreKey] - available[index - 1][scoreKey]))
  }
  const best = Math.max(...scores)
  const worst = Math.min(...scores)
  return {
    count: scores.length, baselineRound: first.round, latestRound: latest.round,
    netChange: round(latest[scoreKey] - first[scoreKey]), rankGain: first[rankKey] - latest[rankKey],
    mean: round(mean), scoreStdDev: scores.length < 2 ? null : round(Math.sqrt(variance)),
    range: round(best - worst), best, worst,
    averageAbsoluteChange: changes.length ? round(changes.reduce((sum, change) => sum + Math.abs(change), 0) / changes.length) : null,
    adjacentIntervals: changes.length, improvedIntervals: changes.filter((change) => change > 0).length,
    declinedIntervals: changes.filter((change) => change < 0).length, unchangedIntervals: changes.filter((change) => change === 0).length,
  }
}

/** 中文注释：同轮修正只保留最后快照；累计净变化可用独立基线，避免分页后误把窗口起点称为首轮。 */
export function analyzeCompetitionTrend(rounds, sectionId = '', baseline = null) {
  const byRound = new Map()
  for (const source of rounds) {
    if (!Number.isSafeInteger(source.round) || source.round < 1) continue
    const previous = byRound.get(source.round)
    if (!previous || source.runId > previous.runId) byRound.set(source.round, source)
  }
  const points = [...byRound.values()].sort((left, right) => left.round - right.round)
    .map((source) => pointFor(source, sectionId)).filter(Boolean)
  const baselinePoint = baseline ? pointFor(baseline, sectionId) : null
  return { points, user: statistics(points, 'userScore', 'userRank', baselinePoint), opponent: statistics(points, 'opponentScore', 'opponentRank', baselinePoint) }
}