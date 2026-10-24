import type { CompetitionEvolution, CompetitionOpponentEvolution } from './competitionEvolution.mjs'

export type CompetitionScope = 'class' | 'school' | 'city' | 'province' | 'national' | 'custom'

export type CompetitionSection = {
  id: string
  name: string
  maxScore: number
  score: number
  step: number
  /** 分部基准得分率；省略时使用群体基准，不由用户得分推导。 */
  meanRate?: number
}

export type CompetitionPopulation = {
  scope: CompetitionScope
  size: number
  /** 截断前的中心得分率，实际样本均值在报告中单独显示。 */
  meanRate: number
  spread: number
  correlation: number
  volatility: number
  ageMin: number
  ageMax: number
  femaleRatio: number
  occupations: string[]
  surnames: string[]
  givenNames: string[]
}

export type CompetitionInput = {
  title: string
  seed: string
  totalOnly: boolean
  sections: CompetitionSection[]
  population: CompetitionPopulation
}

export type CompetitionOpponent = {
  id: string
  name: string
  gender: '男' | '女'
  age: number
  occupation: string
  total: number
  /** exact=false 时为样本名次，不能作为完整地区名次展示。 */
  rank: number
  sectionScores: Record<string, number>
  evolution?: CompetitionOpponentEvolution
}

export type CompetitionSectionDiagnostic = {
  id: string
  name: string
  score: number
  maxScore: number
  rank: number
  rankInterval: [number, number]
  mean: number
  median: number
  percentile: number
  peerMean: number
  /** 正值表示低于相近总分对手均值，不代表已确定的知识缺口。 */
  gapToPeers: number
  recoverableScore: number
  suggestion: string
}

export type CompetitionReport = {
  input: CompetitionInput
  modelVersion: string
  exact: boolean
  rankBasis: 'population' | 'sample'
  populationSize: number
  sampleSize: number
  userTotal: number
  maxTotal: number
  userRank: number
  rankInterval: [number, number]
  /** 与用户同分的对手数量；大榜为估计数量。 */
  ties: number
  /** 严格低于用户的对手比例，范围 0–100。 */
  percentile: number
  meanTotal: number
  medianTotal: number
  opponents: CompetitionOpponent[]
  sections: CompetitionSectionDiagnostic[]
  evolution?: CompetitionEvolution
  comparison?: { sourceRequestId: string }
}

export type CompetitionPreset = Pick<CompetitionPopulation,
  'scope' | 'size' | 'meanRate' | 'spread' | 'ageMin' | 'ageMax' | 'occupations'> & { label: string }

export type Input = CompetitionInput
export type Section = CompetitionSection
export type Population = CompetitionPopulation
export type Opponent = CompetitionOpponent
export type Report = CompetitionReport

export const COMPETITION_MODEL_VERSION: string
export const COMPETITION_EXACT_LIMIT: number
export const COMPETITION_SAMPLE_LIMIT: number
export const COMPETITION_PRESETS: readonly CompetitionPreset[]
export const DEFAULT_COMPETITION_INPUT: CompetitionInput
export function normalizeCompetitionInput(raw?: unknown): CompetitionInput
export function generateCompetition(raw: unknown): CompetitionReport
export function summarizeCompetition(raw: CompetitionInput, opponents: readonly CompetitionOpponent[], options?: { exact?: boolean; modelVersion?: string }): CompetitionReport