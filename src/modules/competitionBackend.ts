import type { CompetitionReport } from '../../shared/competition.mjs'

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

// 中文注释：统一后端入口负责校验、鉴权和重试，此处仅提供懒加载页面所需类型。
export { createCompetitionRun, deleteCompetitionRun, getCompetitionRun, listCompetitionRuns } from './backendHooks'