export type TrendOpponent = {
  id: string
  name: string
  gender: string
  age: number
  occupation: string
  total: number
  rank: number
  sectionScores: Record<string, number>
}
export type TrendRound = {
  runId: number
  round: number
  title: string
  createdAt: string
  userTotal: number
  userRank: number
  rankInterval: [number, number]
  maxTotal: number
  exact: boolean
  populationSize: number
  sampleSize: number
  sections: Array<{ id: string; name: string; maxScore: number; score: number }>
  opponent?: TrendOpponent
}
export type CompetitionTrendQuery = { runId: number; opponentId?: string; limit?: number; beforeRound?: number }
export type CompetitionTrendPage = {
  cohortId: string | null
  anchorRunId: number
  latestRunId: number | null
  rounds: TrendRound[]
  hasMore: boolean
  nextBeforeRound: number | null
  totalRounds: number
  baselineAvailable: boolean
  baseline: TrendRound | null
}
export type TrendPoint = {
  runId: number
  round: number
  title: string
  createdAt: string
  maxScore: number
  userScore: number
  userRank: number
  userRankInterval: [number, number]
  opponentScore: number | null
  opponentRank: number | null
}
export type TrendStatistics = {
  count: number
  baselineRound: number
  latestRound: number
  netChange: number
  rankGain: number
  mean: number
  scoreStdDev: number | null
  range: number
  best: number
  worst: number
  averageAbsoluteChange: number | null
  adjacentIntervals: number
  improvedIntervals: number
  declinedIntervals: number
  unchangedIntervals: number
}
export type TrendAnalysis = { points: TrendPoint[]; user: TrendStatistics | null; opponent: TrendStatistics | null }
export function analyzeCompetitionTrend(rounds: readonly TrendRound[], sectionId?: string, baseline?: TrendRound | null): TrendAnalysis