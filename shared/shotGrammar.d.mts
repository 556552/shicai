export const SHOT_ID_PATTERN: RegExp
export const SHOT_SCALES: readonly string[]
export const SHOT_ANGLES: readonly string[]
export const SHOT_FRAMINGS: readonly string[]
export const SHOT_COMPOSITIONS: readonly string[]
export const SHOT_MOVEMENTS: readonly string[]
export const SHOT_LIGHTINGS: readonly string[]
export const SHOT_GRADES: readonly string[]
export const SHOT_PACK_IDS: readonly string[]
export const DEFAULT_SHOT_PACK: string
export const SHOT_SCENE_ALIASES: Readonly<Record<string, string>>
export function normalizeShotId(value: unknown): string
export function normalizeShotPackId(value: unknown): string
export function normalizeShotGrammar(value: unknown): {
  scale: string
  angle: string
  framing: string
  composition: string
  movement: string
  lighting: string
  grade: string
  lensMm: number
  focus: { x: number; y: number }
}
export function resolveShotId(value: unknown): string
export function shotIdEquivalents(value: unknown): string[]
