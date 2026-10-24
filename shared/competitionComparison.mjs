import { summarizeCompetition } from './competition.mjs'
import { normalizeRoundInput } from './competitionEvolution.mjs'

// 中文注释：修正用户成绩只重排同一份冻结成绩，不能触发事件、推进轮次或修改人物状态。
export function compareCompetitionReport(previousReport, raw) {
  const input = normalizeRoundInput(previousReport, raw)
  const opponents = previousReport.opponents.map((opponent) => ({
    ...opponent,
    ...(opponent.evolution ? { evolution: { ...opponent.evolution } } : {}),
  }))
  const report = summarizeCompetition(input, opponents, { exact: previousReport.exact, modelVersion: previousReport.modelVersion })
  if (previousReport.evolution) {
    for (const opponent of report.opponents) {
      opponent.evolution.rankDelta = opponent.evolution.previousRank - opponent.rank
    }
    report.evolution = {
      ...previousReport.evolution,
      userDelta: Math.round((report.userTotal - previousReport.evolution.previousUserTotal) * 1000) / 1000,
      userRankDelta: previousReport.evolution.previousUserRank - report.userRank,
    }
  }
  return report
}