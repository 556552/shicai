export type CompetitionReasonCode = 'practice' | 'review_gap' | 'focused' | 'distracted'
export const COMPETITION_REASON_CATALOG_VERSION: number
export const COMPETITION_REASON_COUNT: number
export const COMPETITION_REASON_DIMENSIONS: Readonly<{ focuses: number; behaviors: number; contexts: number }>
export function isCompetitionReason(code: unknown, reasonId: unknown): boolean
export function getCompetitionReason(code: unknown, reasonId: unknown): string | null