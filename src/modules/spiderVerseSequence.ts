// The reel is intentionally nine beats long: the eighth beat is the third-suit
// boss breakthrough and the ninth beat is the quiet partner coda.
export type SpiderVerseBuiltinScene = 'boss' | 'clash' | 'girlfriend' | 'kiss' | 'rest' | 'sense' | 'swing' | 'threat'

/**
 * 场景 id 对外是开放的字符串：内置分镜给出补全提示，同时允许调用方注册新的
 * 手绘场景而不必回头修改这里的类型。
 */
export type SpiderVerseScene = SpiderVerseBuiltinScene | (string & {})

export const SPIDER_VERSE_BUILTIN_SEQUENCE: readonly SpiderVerseScene[] = Object.freeze([
  'sense',
  'swing',
  'threat',
  'clash',
  'kiss',
  'boss',
  'rest',
  'boss',
  'girlfriend',
])

export const SPIDER_VERSE_SEQUENCE_LENGTH = SPIDER_VERSE_BUILTIN_SEQUENCE.length

/** 自定义编排为空时回退到内置九拍，保证任何配置下都有可播放的分镜。 */
export function spiderVerseSceneOrder(order?: readonly SpiderVerseScene[]) {
  return order?.length ? order : SPIDER_VERSE_BUILTIN_SEQUENCE
}

export function spiderVerseSequenceStep(sequence: number, order?: readonly SpiderVerseScene[]) {
  if (!Number.isFinite(sequence)) return 1
  const normalized = Math.max(1, Math.trunc(sequence))
  return (normalized - 1) % spiderVerseSceneOrder(order).length + 1
}

export function spiderVerseScene(sequence: number, order?: readonly SpiderVerseScene[]) {
  const scenes = spiderVerseSceneOrder(order)
  return scenes[spiderVerseSequenceStep(sequence, scenes) - 1]
}
