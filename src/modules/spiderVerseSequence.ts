// The reel is intentionally nine beats long: the eighth beat is the third-suit
// boss breakthrough and the ninth beat is the quiet partner coda.
export const SPIDER_VERSE_SEQUENCE_LENGTH = 9

export type SpiderVerseScene = 'boss' | 'clash' | 'girlfriend' | 'kiss' | 'rest' | 'sense' | 'swing' | 'threat'

const SPIDER_VERSE_SCENES: readonly SpiderVerseScene[] = [
  'sense',
  'swing',
  'threat',
  'clash',
  'kiss',
  'boss',
  'rest',
  'boss',
  'girlfriend',
]

export function spiderVerseSequenceStep(sequence: number) {
  if (!Number.isFinite(sequence)) return 1
  const normalized = Math.max(1, Math.trunc(sequence))
  return (normalized - 1) % SPIDER_VERSE_SEQUENCE_LENGTH + 1
}

export function spiderVerseScene(sequence: number) {
  return SPIDER_VERSE_SCENES[spiderVerseSequenceStep(sequence) - 1]
}
