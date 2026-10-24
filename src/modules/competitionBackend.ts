import type { CompetitionReport } from '../../shared/competition.mjs'
import type { EvolutionConfig } from '../../shared/competitionEvolution.mjs'

export type CompetitionRun = {
  id: number
  createdAt: string
  report: CompetitionReport
}

export type CompetitionRunSummary = {
  id: number
  title: string
  createdAt: string
  populationSize: number
  userTotal: number
  maxTotal: number
  userRank: number
  exact: boolean
}

export type CompetitionRunPage = { items: CompetitionRunSummary[]; hasMore: boolean }
export type CompetitionRunQuery = { limit?: number; beforeId?: number }

export type CompetitionCohortState = {
  cohortId: string | null
  latestRunId: number
  revision: number
  round: number
  config: EvolutionConfig | null
}

export type AdvanceCompetitionRoundPayload = {
  previousRunId: number
  requestId: string
  input: import('../../shared/competition.mjs').CompetitionInput
  intervalDays: number
  config: EvolutionConfig
}

export type CompareCompetitionRunPayload = {
  sourceRunId: number
  requestId: string
  input: import('../../shared/competition.mjs').CompetitionInput
}

// 中文注释：统一后端入口负责校验、鉴权和重试，此处仅提供懒加载页面所需类型。
export { advanceCompetitionRound, compareCompetitionRun, createCompetitionRun, deleteCompetitionRun, getCompetitionRun, listCompetitionRuns, loadCompetitionCohort, loadCompetitionTrend } from './backendHooks'
export type { CompetitionTrendPage, CompetitionTrendQuery, TrendRound } from '../../shared/competitionTrend.mjs'