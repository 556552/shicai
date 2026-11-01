import { SPIDER_VERSE_MAX_BEAT } from './spiderVerseEffectBinding.mjs'
import {
  DEFAULT_SHOT_PACK,
  normalizeShotGrammar,
  normalizeShotId,
  normalizeShotPackId,
  resolveShotId,
  SHOT_SCENE_ALIASES,
} from './shotGrammar.mjs'

function hud(camera, lens, label, kicker, signal, title, detail, energy) {
  return { camera, lens, label, kicker, signal, title, detail, energy }
}

function entry(id, family, grammar, hudFields, durationMs = 3_200) {
  return Object.freeze({
    id,
    family,
    grammar: normalizeShotGrammar(grammar),
    hud: Object.freeze(hudFields),
    durationMs,
  })
}

/** 24 条技法原型。名字是镜头句式，不是片名或角色。 */
export const SHOT_ARCHETYPES = Object.freeze({
  'iris-ecu': entry('iris-ecu', 'closeup', { scale: 'ecu', angle: 'eye', framing: 'single', composition: 'center', lighting: 'rim', grade: 'soft', lensMm: 85, focus: { x: 46, y: 36 } }, hud('ECU / IRIS', '85mm', '虹膜特写', 'IRIS', 'IRIS / ECU', '虹膜特写', '单眼合焦 · 极浅景深', 82)),
  'face-cu': entry('face-cu', 'closeup', { scale: 'cu', angle: 'eye', framing: 'single', composition: 'thirds', lighting: 'soft', grade: 'soft', lensMm: 85, focus: { x: 50, y: 38 } }, hud('CU / FACE', '85mm', '面容特写', 'FACE', 'FACE / CU', '面容特写', '头肩入框 · 表情读点', 74)),
  'insert-macro': entry('insert-macro', 'closeup', { scale: 'ecu', angle: 'high', framing: 'insert', composition: 'center', lighting: 'hard', grade: 'strong', lensMm: 100, focus: { x: 50, y: 48 } }, hud('ECU / INSERT', '100mm', '插入微距', 'MACRO', 'INSERT / MACRO', '插入微距', '物件顶满 · 环境消失', 88)),
  'reaction-cu': entry('reaction-cu', 'closeup', { scale: 'cu', angle: 'eye', framing: 'single', composition: 'thirds', lighting: 'side', grade: 'standard', lensMm: 75, focus: { x: 58, y: 40 } }, hud('CU / REACT', '75mm', '反应特写', 'REACT', 'REACT / CU', '反应特写', '视线出画 · 停半拍', 70)),
  'invert-rain-two': entry('invert-rain-two', 'two', { scale: 'mcu', angle: 'eye', framing: 'two', composition: 'frame-in-frame', lighting: 'rim', grade: 'soft', lensMm: 50, focus: { x: 50, y: 56 } }, hud('MCU / INVERT', '50mm', '倒悬双人', '50MM', 'RAIN / LIFT', '雨巷倒悬', '面孔对位 · 巷雨反光', 76)),
  'profile-two': entry('profile-two', 'two', { scale: 'ms', angle: 'profile', framing: 'two', composition: 'symmetrical', lighting: 'side', grade: 'soft', lensMm: 50, focus: { x: 50, y: 46 } }, hud('MS / PROFILE', '50mm', '侧面双人', 'PROFILE', 'PROFILE / TWO', '侧面双人', '对位侧面 · 中线切开', 68)),
  'ots-threat': entry('ots-threat', 'two', { scale: 'cu', angle: 'back', framing: 'ots', composition: 'thirds', lighting: 'low-key', grade: 'strong', lensMm: 100, focus: { x: 50, y: 34 } }, hud('MACRO / OTS', '100mm', '过肩威胁', '100MM', 'TRACE / MACRO', '过肩威胁', '肩头压框 · 主体涨满', 89)),
  'plan-americain': entry('plan-americain', 'two', { scale: 'mls', angle: 'eye', framing: 'two', composition: 'thirds', lighting: 'soft', grade: 'standard', lensMm: 40, focus: { x: 46, y: 52 } }, hud('MLS / TWO', '40mm', '美式中全', 'MLS', 'PLAN / TWO', '美式中全景', '膝上入画 · 对手同框', 64)),
  'els-establish': entry('els-establish', 'space', { scale: 'els', angle: 'high', framing: 'single', composition: 'horizontal', lighting: 'soft', grade: 'soft', lensMm: 24, focus: { x: 50, y: 62 } }, hud('ELS / EST', '24mm', '建立远景', 'EST', 'WIDE / EST', '建立远景', '人落成点 · 城市铺开', 54)),
  'low-wide-launch': entry('low-wide-launch', 'space', { scale: 'ls', angle: 'low', framing: 'single', composition: 'diagonal', movement: 'track', lighting: 'rim', grade: 'standard', lensMm: 24, focus: { x: 38, y: 62 } }, hud('WS / LOW', '24mm', '低机位腾跃', '24MM', 'WIDE / TRACK', '低机位腾跃', '广角透视 · 人压左下', 94)),
  'high-hold': entry('high-hold', 'space', { scale: 'ls', angle: 'high', framing: 'two', composition: 'center', lighting: 'soft', grade: 'soft', lensMm: 40, focus: { x: 48, y: 58 } }, hud('HIGH / HOLD', '40mm', '俯拍静场', '40MM', 'NIGHT / HOLD', '俯拍静场', '人落到网 · 月亮主光', 62)),
  'worms-monument': entry('worms-monument', 'space', { scale: 'ls', angle: 'worms-eye', framing: 'single', composition: 'center', lighting: 'rim', grade: 'strong', lensMm: 18, focus: { x: 50, y: 28 } }, hud('ELS / WORM', '18mm', '虫视丰碑', 'WORM', 'WORM / UP', '虫视丰碑', '贴地仰望 · 主体压顶', 90)),
  'dutch-two-clash': entry('dutch-two-clash', 'clash', { scale: 'ms', angle: 'dutch', framing: 'two', composition: 'diagonal', lighting: 'hard', grade: 'strong', lensMm: 35, focus: { x: 50, y: 48 } }, hud('DUTCH / TWO', '35mm', '荷兰角对位', '35MM', 'CLASH / DUTCH', '荷兰角对位', '地平线斜 · 冲击合点', 100)),
  'low-smash': entry('low-smash', 'clash', { scale: 'ms', angle: 'low', framing: 'two', composition: 'diagonal', movement: 'dolly-in', lighting: 'hard', grade: 'strong', lensMm: 21, focus: { x: 46, y: 52 } }, hud('LOW / SMASH', '21mm', '仰拍撞击', '21MM', 'SUIT / SMASH', '仰拍撞击', '从画底升 · 碰撞在核', 100)),
  'ews-surge': entry('ews-surge', 'clash', { scale: 'els', angle: 'low', framing: 'two', composition: 'center', lighting: 'hard', grade: 'strong', lensMm: 18, focus: { x: 52, y: 46 } }, hud('EWS / SURGE', '18mm', '极广冲击', '18MM', 'SURGE / EWS', '极广冲击', '人退成点 · 波环当主体', 100)),
  'silhouette-coda': entry('silhouette-coda', 'coda', { scale: 'ls', angle: 'eye', framing: 'silhouette', composition: 'horizontal', lighting: 'rim', grade: 'soft', lensMm: 35, focus: { x: 50, y: 64 } }, hud('WS / SIL', '35mm', '剪影尾声', '35MM', 'CODA / SIL', '剪影尾声', '天际线双人 · 城市焦外', 70)),
  'window-frame': entry('window-frame', 'coda', { scale: 'ms', angle: 'eye', framing: 'single', composition: 'frame-in-frame', lighting: 'soft', grade: 'soft', lensMm: 50, focus: { x: 50, y: 48 } }, hud('MS / FRAME', '50mm', '窗框画中画', 'FRAME', 'WINDOW / FRAME', '窗框画中画', '建筑夹人 · 视线内收', 58)),
  'noir-slat': entry('noir-slat', 'style', { scale: 'cu', angle: 'eye', framing: 'single', composition: 'thirds', lighting: 'low-key', grade: 'strong', lensMm: 50, focus: { x: 42, y: 40 } }, hud('CU / SLAT', '50mm', '条纹光特写', 'SLAT', 'NOIR / SLAT', '条纹光特写', '百叶窗光 · 半脸落影', 80)),
  'tatami-low': entry('tatami-low', 'style', { scale: 'ms', angle: 'low', framing: 'single', composition: 'horizontal', lighting: 'soft', grade: 'soft', lensMm: 40, focus: { x: 50, y: 58 } }, hud('MS / TATAMI', '40mm', '榻榻米低机位', 'TATAMI', 'LOW / HOLD', '榻榻米低机位', '机位贴地 · 室内横线', 56)),
  'rain-medium': entry('rain-medium', 'style', { scale: 'ms', angle: 'eye', framing: 'single', composition: 'thirds', lighting: 'rim', grade: 'soft', lensMm: 50, focus: { x: 54, y: 46 } }, hud('MS / RAIN', '50mm', '雨夜中景', 'RAIN', 'NIGHT / RAIN', '雨夜中景', '雨丝竖线 · 路灯轮廓', 66)),
  'tableau-group': entry('tableau-group', 'style', { scale: 'ls', angle: 'eye', framing: 'group', composition: 'symmetrical', lighting: 'high-key', grade: 'standard', lensMm: 35, focus: { x: 50, y: 50 } }, hud('LS / TABLEAU', '35mm', '群像舞台', 'GROUP', 'TABLEAU / HOLD', '群像舞台', '多人冻结 · 中轴对称', 60)),
  'corridor-track': entry('corridor-track', 'style', { scale: 'ms', angle: 'eye', framing: 'single', composition: 'center', movement: 'track', lighting: 'hard', grade: 'standard', lensMm: 35, focus: { x: 50, y: 44 } }, hud('MS / TRACK', '35mm', '走廊跟拍', 'TRACK', 'CORRIDOR / TRACK', '走廊跟拍', '灭点居中 · 墙线收束', 86)),
  'smash-zoom': entry('smash-zoom', 'style', { scale: 'cu', angle: 'eye', framing: 'single', composition: 'center', movement: 'zoom-in', lighting: 'hard', grade: 'strong', lensMm: 85, focus: { x: 50, y: 40 } }, hud('CU / ZOOM', '85mm', '冲击变焦', 'ZOOM', 'SMASH / ZOOM', '冲击变焦', '光学逼近 · 背景压扁', 96)),
  'match-graphic': entry('match-graphic', 'style', { scale: 'ms', angle: 'eye', framing: 'insert', composition: 'center', movement: 'static', lighting: 'soft', grade: 'standard', lensMm: 50, focus: { x: 50, y: 50 } }, hud('MS / MATCH', '50mm', '图形匹配', 'MATCH', 'GRAPHIC / MATCH', '图形匹配', '形状对位 · 留给下一刀', 52)),
})

const SPIDER_OVERLAYS = Object.freeze({
  sense: { hud: hud('ECU / IRIS', '85mm', '头像', 'IRIS', 'MASK / ECU', '蛛感特写', '单眼合焦 · 面罩扫描', 82) },
  portrait: { hud: hud('ECU / IRIS', '85mm', '头像', 'IRIS', 'MASK / ECU', '蛛感特写', '单眼合焦 · 面罩扫描', 82) },
  swing: { hud: hud('WS / LOW', '24mm', '全身喷网', '24MM', 'WEB / TRACK', '低机位喷网腾跃', '广角透视 · 三路蛛丝', 94) },
  threat: { hud: hud('MACRO / OTS', '100mm', '毒液警报', '100MM', 'TRACE / MACRO', '共生体逼近', '过肩威胁 · 蛛感过载', 89) },
  clash: { hud: hud('DUTCH / TWO', '35mm', '毒液搏斗', '35MM', 'CLASH / DUTCH', '对位搏斗', '倾斜双人 · 冲击合点', 100) },
  kiss: { hud: hud('MCU / INVERT', '50mm', '倒悬之吻', '50MM', 'RAIN / LIFT', '雨巷倒悬之吻', '面罩掀起 · 巷雨反光', 76) },
  boss: { hud: hud('EWS / SURGE', '18mm', '终极对冲', '18MM', 'BOSS / EWS', '毒液终极对冲', '极广冲击 · 蛛网护盾', 100) },
  rest: { hud: hud('HIGH / HOLD', '40mm', '蛛网停泊', '40MM', 'NIGHT / HOLD', '城市上空停泊', '俯拍静场 · 月光蛛网', 62) },
  girlfriend: { hud: hud('WS / SIL', '35mm', '并肩尾声', '35MM', 'CODA / SIL', '天台并肩尾声', '剪影双人 · 城市焦外', 70) },
  breakthrough: { hud: hud('LOW / SMASH', '21mm', '三代破局', '21MM', 'SUIT / SMASH', '第三套战衣破局', '仰拍碰撞 · 双重残影', 100) },
})

const NOIR_OVERLAYS = Object.freeze({
  'noir-slat': { hud: hud('CU / SLAT', '50mm', '条纹光', 'SLAT', 'NOIR / SLAT', '条纹光特写', '百叶窗光 · 半脸落影', 80) },
  'profile-two': { hud: hud('MS / PROFILE', '50mm', '侧面双人', 'PROFILE', 'NOIR / TWO', '雨巷侧面', '对位侧面 · 烟与雨', 68) },
  'high-hold': { hud: hud('HIGH / HOLD', '40mm', '俯拍街道', 'HIGH', 'NOIR / HIGH', '俯拍街道', '街灯网格 · 人落成点', 62) },
  'silhouette-coda': { hud: hud('WS / SIL', '35mm', '门口剪影', 'CODA', 'NOIR / SIL', '门口剪影', '雨中停步 · 轮廓收场', 70) },
})

function quoteOverlay(archetypeId, label, quote) {
  return Object.freeze({
    archetypeId,
    durationMs: 5_200,
    hud: { ...SHOT_ARCHETYPES[archetypeId].hud, label, title: label, detail: quote.text },
    quote: Object.freeze(quote),
  })
}

// 台词属于主题内的独立场景，不注册全局别名，避免复用镜头语法时串用人物素材。
const QUOTE_OVERLAYS = Object.freeze({
  'quote-responsibility': quoteOverlay('face-cu', '责任', { text: '能力越大，责任越大。', original: 'With great power comes great responsibility.', speaker: '本叔叔', source: '蜘蛛侠' }),
  'quote-mask': quoteOverlay('reaction-cu', '面具', { text: '任何人都可以戴上面具。', original: 'Anyone can wear the mask.', speaker: '迈尔斯', source: '蜘蛛侠：平行宇宙' }),
  'quote-faith': quoteOverlay('low-wide-launch', '信仰之跃', { text: '这就是信仰的一跃。', original: "It's a leap of faith.", speaker: '彼得·B·帕克', source: '蜘蛛侠：平行宇宙' }),
  'quote-together': quoteOverlay('tableau-group', '三代同框', { text: '我爱你们，伙计们。', original: 'I love you guys.', speaker: '彼得三号', source: '蜘蛛侠：英雄无归' }),
})
const QUOTE_SEQUENCE = Object.freeze(Object.keys(QUOTE_OVERLAYS))

export const SHOT_PACKS = Object.freeze({
  'spider-verse': Object.freeze({
    id: 'spider-verse',
    label: 'Spider-Verse',
    defaultSequence: Object.freeze(['sense', 'swing', 'threat', 'clash', 'kiss', 'boss', 'rest', 'boss', 'girlfriend']),
    showcaseSequence: Object.freeze(['portrait', 'swing', 'clash', 'threat', 'kiss', 'boss', 'rest', 'breakthrough', 'girlfriend']),
    overlays: SPIDER_OVERLAYS,
  }),
  noir: Object.freeze({
    id: 'noir',
    label: 'Noir',
    defaultSequence: Object.freeze(['noir-slat', 'profile-two', 'high-hold', 'silhouette-coda']),
    showcaseSequence: Object.freeze(['noir-slat', 'profile-two', 'high-hold', 'silhouette-coda']),
    overlays: NOIR_OVERLAYS,
  }),
  'spider-quotes': Object.freeze({
    id: 'spider-quotes',
    label: '经典台词',
    defaultSequence: QUOTE_SEQUENCE,
    showcaseSequence: QUOTE_SEQUENCE,
    overlays: QUOTE_OVERLAYS,
  }),
})

export function listedShotPacks() {
  return Object.values(SHOT_PACKS).map((pack) => ({ id: pack.id, label: pack.label }))
}

export function resolveShotPack(value) {
  return SHOT_PACKS[normalizeShotPackId(value) || DEFAULT_SHOT_PACK] ?? SHOT_PACKS[DEFAULT_SHOT_PACK]
}

export function shotPackDefaultSequence(value) {
  return [...resolveShotPack(value).defaultSequence]
}

export function shotPackShowcaseSequence(value) {
  return [...resolveShotPack(value).showcaseSequence]
}

export function knownShotId(value) {
  const id = normalizeShotId(value)
  if (!id) return false
  return Object.hasOwn(SHOT_ARCHETYPES, id) || Object.hasOwn(SHOT_SCENE_ALIASES, id)
    || Object.values(SHOT_PACKS).some((pack) => Object.hasOwn(pack.overlays, id))
}

function mergeHud(base, overlay) {
  if (!overlay) return base
  return { ...base, ...overlay }
}

/** 把场景 id 或原型 id 收成一份可直接渲染的条目；未知 id 返回 null。 */
export function resolveShotEntry(value, packId) {
  const raw = normalizeShotId(value)
  if (!raw) return null
  const pack = resolveShotPack(packId)
  const sceneOverlay = Object.hasOwn(pack.overlays, raw) ? pack.overlays[raw] : null
  const archetypeId = sceneOverlay?.archetypeId || resolveShotId(raw)
  const archetype = Object.hasOwn(SHOT_ARCHETYPES, archetypeId) ? SHOT_ARCHETYPES[archetypeId] : null
  if (!archetype) return null
  const overlay = sceneOverlay ?? (Object.hasOwn(pack.overlays, archetypeId) ? pack.overlays[archetypeId] : null)
  return {
    id: raw,
    archetypeId,
    family: archetype.family,
    packId: pack.id,
    grammar: archetype.grammar,
    hud: mergeHud(archetype.hud, overlay?.hud),
    durationMs: overlay?.durationMs ?? archetype.durationMs,
    ...(overlay?.quote ? { quote: overlay.quote } : {}),
  }
}

/** 有自定义编排就播那条 reel，否则回退到当前包的展台默认序列。 */
export function resolveShowcaseReelIds(packId, sequence) {
  const ids = Array.isArray(sequence)
    ? sequence.map((item) => normalizeShotId(item)).filter(Boolean)
    : []
  return ids.length ? ids.slice(0, SPIDER_VERSE_MAX_BEAT) : shotPackShowcaseSequence(packId)
}

/**
 * 按 Clip + metadata.cinematic 收成可导出的 reel，字段对齐 OTIO 习惯，
 * 第一期不引入 OTIO 运行时。
 */
export function toCinematicReel(packId, sequence) {
  const pack = resolveShotPack(packId)
  const ids = resolveShowcaseReelIds(pack.id, sequence?.length ? sequence : pack.defaultSequence)
  return {
    name: pack.id,
    metadata: { cinematic: { pack: pack.id } },
    tracks: [{
      name: 'video',
      children: ids.map((id) => {
        const entry = resolveShotEntry(id, pack.id)
        return {
          name: id,
          metadata: {
            cinematic: entry
              ? {
                  archetypeId: entry.archetypeId,
                  durationMs: entry.durationMs,
                  grammar: entry.grammar,
                  hud: entry.hud,
                  ...(entry.quote ? { quote: entry.quote } : {}),
                }
              : { archetypeId: id },
          },
        }
      }),
    }],
  }
}

export function sequenceFromCinematicReel(reel) {
  const tracks = reel && typeof reel === 'object' ? reel.tracks : null
  const children = Array.isArray(tracks) && tracks[0] && Array.isArray(tracks[0].children) ? tracks[0].children : []
  return children
    .map((clip) => normalizeShotId(clip && typeof clip === 'object' ? clip.name : ''))
    .filter(Boolean)
    .slice(0, SPIDER_VERSE_MAX_BEAT)
}

export function shotEffectSceneOptions(packId) {
  const pack = resolveShotPack(packId)
  const options = []
  const seen = new Set()
  const push = (value) => {
    const entry = resolveShotEntry(value, pack.id)
    if (!entry || seen.has(entry.id)) return
    seen.add(entry.id)
    options.push({ id: entry.id, label: entry.hud.label })
  }
  for (const id of pack.defaultSequence) push(id)
  for (const id of pack.showcaseSequence) push(id)
  for (const id of Object.keys(pack.overlays)) push(id)
  for (const id of Object.keys(SHOT_ARCHETYPES)) push(id)
  return options
}
