import type { CompetitionInput, CompetitionReport } from './competition.mjs'

export type EvolutionConfig = {
  mode: 'stable' | 'growth'
  eventProbability: number
  positiveRatio: number
  longTermRatio: number
  minImpactRate: number
  maxImpactRate: number
  noiseRate: number
  retention: number
  significantRate: number
}
export type EvolutionEvent = {
  code: 'practice' | 'review_gap' | 'focused' | 'distracted'
  sectionId: string
  term: 'long' | 'temporary'
  impact: number
  /** v2 原因情境编号，v1 历史事件不包含此字段。 */
  reasonId?: number
}
export type CompetitionOpponentEvolution = {
  previousTotal: number
  previousRank: number
  delta: number
  rankDelta: number
  sectionDeltas: Record<string, number>
  state: { baseline: number[]; growth: number[]; temporary: number[] }
  events: EvolutionEvent[]
  components: { carry: number; event: number; noise: number }
  significant: boolean
}
export type CompetitionEvolution = {
  cohortId: string
  round: number
  intervalDays: number
  config: EvolutionConfig
  eventCatalogVersion: number
  previousRequestId?: string
  operation?: 'advance' | 'compare'
  previousUserTotal: number
  previousUserRank: number
  userDelta: number
  userRankDelta: number
  summary: { improved: number; declined: number; unchanged: number; events: number; significant: number }
}
export const COMPETITION_EVOLUTION_VERSION: string
export const EVOLUTION_EVENT_CATALOG_VERSION: number
export const EVOLUTION_EVENT_CATALOG: Readonly<Record<EvolutionEvent['code'], string>>
export const DEFAULT_EVOLUTION_CONFIG: Readonly<EvolutionConfig>
export function normalizeEvolutionConfig(raw?: unknown): EvolutionConfig
export function describeEvolutionEvent(event: EvolutionEvent, catalogVersion?: number): string
export function normalizeRoundInput(previousReport: CompetitionReport, input: CompetitionInput): CompetitionInput
export function advanceCompetition(previousReport: CompetitionReport, input: CompetitionInput, options: {
  cohortId: string; round: number; intervalDays?: number; config?: Partial<EvolutionConfig>
}): CompetitionReport