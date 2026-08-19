// 背景图片与点击特效分镜的绑定规则。服务端校验与前端配置解析共用同一套边界，
// 前端对应实现见 src/modules/spiderVerseRenderConfig.ts，两侧的场景 id 规则必须一致。

/** 编排最多 32 拍，与前端配置解析的上限对齐。 */
export const SPIDER_VERSE_MAX_BEAT = 32

/** 场景 id 同时用作 CSS 类名与 data 属性，因此限制为小写短横线标识符。 */
export const SPIDER_VERSE_SCENE_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

/** 归一化"第几拍"：1 起算，超出范围或非整数视为未绑定。 */
export function normalizeSpiderVerseEffectBeat(value) {
  if (value === null || value === undefined || value === '') return null
  const beat = Math.trunc(Number(value))
  if (!Number.isFinite(beat) || beat < 1 || beat > SPIDER_VERSE_MAX_BEAT) return null
  return beat
}

/** 归一化附带分镜；留空表示沿用该拍原本的分镜。 */
export function normalizeSpiderVerseEffectScene(value) {
  const scene = `${value ?? ''}`.trim().toLowerCase()
  return SPIDER_VERSE_SCENE_ID_PATTERN.test(scene) ? scene : ''
}
