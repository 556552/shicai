export const SHOT_ARCHETYPES: Readonly<Record<string, {
  id: string
  family: string
  grammar: {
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
  hud: {
    camera: string
    lens: string
    label: string
    kicker: string
    signal: string
    title: string
    detail: string
    energy: number
  }
  durationMs: number
}>>
export const SHOT_PACKS: Readonly<Record<string, {
  id: string
  label: string
  defaultSequence: readonly string[]
  showcaseSequence: readonly string[]
  overlays: Readonly<Record<string, { hud?: Record<string, string | number>; durationMs?: number }>>
}>>
export function listedShotPacks(): Array<{ id: string; label: string }>
export function resolveShotPack(value: unknown): (typeof SHOT_PACKS)[string]
export function shotPackDefaultSequence(value: unknown): string[]
export function shotPackShowcaseSequence(value: unknown): string[]
export function knownShotId(value: unknown): boolean
export function resolveShotEntry(value: unknown, packId?: unknown): {
  id: string
  archetypeId: string
  family: string
  packId: string
  grammar: (typeof SHOT_ARCHETYPES)[string]['grammar']
  hud: (typeof SHOT_ARCHETYPES)[string]['hud']
  durationMs: number
} | null
export function resolveShowcaseReelIds(packId?: unknown, sequence?: unknown): string[]
export function toCinematicReel(packId?: unknown, sequence?: unknown): {
  name: string
  metadata: { cinematic: { pack: string } }
  tracks: Array<{
    name: string
    children: Array<{
      name: string
      metadata: { cinematic: Record<string, unknown> }
    }>
  }>
}
export function sequenceFromCinematicReel(reel: unknown): string[]
export function shotEffectSceneOptions(packId?: unknown): Array<{ id: string; label: string }>
