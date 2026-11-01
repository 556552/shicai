// 镜头语法：只放受控词汇与别名。完整原型目录见 shotArchetypeCatalog.mjs，
// 避免把 24 条 HUD 文案拖进首屏配置解析。

/** 与特效场景 id 同一套标识符规则，前后端才能互相认。 */
export const SHOT_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

export const SHOT_SCALES = Object.freeze(['ecu', 'cu', 'mcu', 'ms', 'mls', 'ls', 'els'])
export const SHOT_ANGLES = Object.freeze(['eye', 'high', 'low', 'birds-eye', 'worms-eye', 'dutch', 'profile', 'back'])
export const SHOT_FRAMINGS = Object.freeze(['single', 'two', 'group', 'ots', 'pov', 'insert', 'silhouette'])
export const SHOT_COMPOSITIONS = Object.freeze(['center', 'thirds', 'diagonal', 'frame-in-frame', 'symmetrical', 'horizontal'])
export const SHOT_MOVEMENTS = Object.freeze([
  'static',
  'dolly-in',
  'dolly-out',
  'pan',
  'tilt',
  'truck',
  'crane',
  'track',
  'zoom-in',
  'zoom-out',
  'handheld',
  'roll',
])
export const SHOT_LIGHTINGS = Object.freeze(['high-key', 'low-key', 'hard', 'soft', 'rim', 'side', 'top'])
export const SHOT_GRADES = Object.freeze(['soft', 'standard', 'strong'])
export const SHOT_PACK_IDS = Object.freeze(['spider-verse', 'noir', 'spider-quotes'])
export const DEFAULT_SHOT_PACK = 'spider-verse'

/**
 * 旧场景 id → 通用原型。点击特效与背景绑定继续写 sense/kiss，
 * 解析后落到 iris-ecu / invert-rain-two，主题包只是皮肤。
 */
export const SHOT_SCENE_ALIASES = Object.freeze({
  sense: 'iris-ecu',
  portrait: 'iris-ecu',
  swing: 'low-wide-launch',
  threat: 'ots-threat',
  clash: 'dutch-two-clash',
  kiss: 'invert-rain-two',
  boss: 'ews-surge',
  rest: 'high-hold',
  girlfriend: 'silhouette-coda',
  breakthrough: 'low-smash',
})

function text(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function normalizeShotId(value) {
  const raw = text(value)
  return SHOT_ID_PATTERN.test(raw) ? raw : ''
}

export function normalizeShotPackId(value) {
  const raw = normalizeShotId(value)
  return SHOT_PACK_IDS.includes(raw) ? raw : ''
}

function pickEnum(value, allowed, fallback) {
  const raw = text(value)
  if (!raw || raw === 'other' || raw === 'unknown') return fallback
  return allowed.includes(raw) ? raw : fallback
}

function finitePercent(value, fallback) {
  const next = Number(value)
  if (!Number.isFinite(next)) return fallback
  return Math.min(100, Math.max(0, next))
}

/** 非法维度丢弃并回退默认值，保证任何配置下语法对象都完整。 */
export function normalizeShotGrammar(value) {
  const source = value && typeof value === 'object' ? value : {}
  const focus = source.focus && typeof source.focus === 'object' ? source.focus : {}
  const lens = Number(source.lensMm)
  return {
    scale: pickEnum(source.scale, SHOT_SCALES, 'ms'),
    angle: pickEnum(source.angle, SHOT_ANGLES, 'eye'),
    framing: pickEnum(source.framing, SHOT_FRAMINGS, 'single'),
    composition: pickEnum(source.composition, SHOT_COMPOSITIONS, 'center'),
    movement: pickEnum(source.movement, SHOT_MOVEMENTS, 'static'),
    lighting: pickEnum(source.lighting, SHOT_LIGHTINGS, 'soft'),
    grade: pickEnum(source.grade, SHOT_GRADES, 'standard'),
    lensMm: Number.isFinite(lens) ? Math.min(300, Math.max(8, Math.round(lens))) : 50,
    focus: {
      x: finitePercent(focus.x, 50),
      y: finitePercent(focus.y, 50),
    },
  }
}

/** 别名落到原型 id；已经是原型或未知合法 id 则原样返回。 */
export function resolveShotId(value) {
  const id = normalizeShotId(value)
  if (!id) return ''
  return SHOT_SCENE_ALIASES[id] || id
}

/** 同一原型的全部写法（自身 + 别名），供素材键互认。 */
export function shotIdEquivalents(value) {
  const id = normalizeShotId(value)
  if (!id) return []
  const archetypeId = SHOT_SCENE_ALIASES[id] || id
  const ids = [archetypeId]
  for (const [alias, target] of Object.entries(SHOT_SCENE_ALIASES)) {
    if (target === archetypeId) ids.push(alias)
  }
  if (id !== archetypeId) ids.push(id)
  return [...new Set(ids)]
}
