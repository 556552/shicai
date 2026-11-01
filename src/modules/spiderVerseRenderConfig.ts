/**
 * Spider-Verse 特效的渲染配置。同一套分镜编排可以切换三种互换的呈现方式，
 * 避免把"怎么画"写死在特效组件里：
 * - vector：只跑内置手绘矢量分镜，等同历史行为；
 * - cinematic：使用主题包内置的写实分镜与镜头运动，未提供素材的场景沿用矢量后期；
 * - media：改用调用方自备的实拍或预渲染素材，缺素材的场景自动回退到 cinematic。
 * 内置写实图与台词短片按需加载；调用方仍可用自己的图片、视频和字幕覆盖。
 */
import { normalizeSpiderVerseEffectBeat } from '../../shared/spiderVerseEffectBinding.mjs'
import { DEFAULT_SHOT_PACK, normalizeShotPackId, shotIdEquivalents } from '../../shared/shotGrammar.mjs'
import { SPIDER_VERSE_BUILTIN_SEQUENCE } from './spiderVerseSequence'
import type { ShotQuote } from '../../shared/shotArchetypeCatalog.mjs'

export type SpiderVerseRenderMode = 'cinematic' | 'media' | 'vector'

/** 后期强度。素材本身已有调色时可以调低，纯矢量分镜适合调高。 */
export type SpiderVerseGrade = 'soft' | 'standard' | 'strong'

export type SpiderVerseSceneMedia = {
  /** 等分图集的零基帧索引；只影响图片，视频仍按完整画面播放。 */
  atlas?: { columns: number; rows: number; index: number }
  /** 素材裁切方式，语义与 CSS object-fit 一致。 */
  fit: 'contain' | 'cover'
  /** 静态素材地址；没有 video 时直接作为该场景画面。 */
  image: string
  /** 叠加不透明度，便于素材与蛛网层混合。 */
  opacity: number
  /** 视频首帧占位图，避免解码完成前出现黑场。 */
  poster: string
  /** 视频素材地址，优先级高于 image。 */
  video: string
}

export type SpiderVerseRenderConfig = {
  /** 点击镜头停留时间；留空沿用原有短促反馈。 */
  durationMs?: number
  grade: SpiderVerseGrade
  /** 场景 id 到素材的映射，仅在 media 模式下生效。 */
  media: Record<string, SpiderVerseSceneMedia>
  mode: SpiderVerseRenderMode
  /** 主题包；只决定默认 reel 与文案覆盖，不改变镜头语法。 */
  pack: string
  /** false 关闭所有台词；单场景 null 只隐藏该幕，其余沿用主题默认值。 */
  quotes?: false | Record<string, ShotQuote | null>
  /** 自定义分镜编排；为空表示沿用当前包的默认 reel。 */
  sequence: string[]
}

export type SpiderVerseSceneMediaInput = {
  atlas?: unknown
  fit?: unknown
  image?: unknown
  opacity?: unknown
  poster?: unknown
  video?: unknown
}

export type SpiderVerseRenderConfigInput = {
  durationMs?: unknown
  grade?: unknown
  media?: unknown
  mode?: unknown
  pack?: unknown
  quotes?: unknown
  sequence?: unknown
} | null | undefined

export const SPIDER_VERSE_RENDER_MODES: readonly SpiderVerseRenderMode[] = Object.freeze(['vector', 'cinematic', 'media'])
export const SPIDER_VERSE_GRADES: readonly SpiderVerseGrade[] = Object.freeze(['soft', 'standard', 'strong'])
export const DEFAULT_SPIDER_VERSE_RENDER_MODE: SpiderVerseRenderMode = 'cinematic'
export const DEFAULT_SPIDER_VERSE_GRADE: SpiderVerseGrade = 'standard'

/** 场景 id 同时用作 CSS 类名与 data 属性，因此限制为小写短横线标识符。 */
export const SPIDER_VERSE_SCENE_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

const MAX_SEQUENCE_LENGTH = 32
const MAX_MEDIA_SCENES = 32
const MAX_MEDIA_URL_LENGTH = 2_048
// 只放行浏览器可直接播放且不会夹带脚本的来源；javascript: 与 data: 一律拒绝。
const SAFE_MEDIA_PROTOCOLS = new Set(['blob:', 'http:', 'https:'])

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

/** 校验素材地址：允许同源相对路径与安全协议的绝对地址，其余一律丢弃。 */
export function normalizeSpiderVerseMediaUrl(value: unknown) {
  const raw = text(value)
  if (!raw || raw.length > MAX_MEDIA_URL_LENGTH) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    try {
      return SAFE_MEDIA_PROTOCOLS.has(new URL(raw).protocol) ? raw : ''
    } catch {
      return ''
    }
  }
  // 协议相对地址（//host/x）会继承页面协议，语义上等价于绝对地址，这里不放行。
  return raw.startsWith('/') && !raw.startsWith('//') ? raw : ''
}

export function normalizeSpiderVerseSceneId(value: unknown) {
  const raw = text(value).toLowerCase()
  return SPIDER_VERSE_SCENE_ID_PATTERN.test(raw) ? raw : ''
}

function normalizeSceneMedia(value: unknown): SpiderVerseSceneMedia | null {
  if (!value || typeof value !== 'object') return null
  const source = value as SpiderVerseSceneMediaInput
  const image = normalizeSpiderVerseMediaUrl(source.image)
  const video = normalizeSpiderVerseMediaUrl(source.video)
  if (!image && !video) return null
  const opacity = Number(source.opacity)
  const atlas = normalizeMediaAtlas(source.atlas)
  return {
    ...(atlas ? { atlas } : {}),
    fit: source.fit === 'contain' ? 'contain' : 'cover',
    image,
    opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1,
    poster: normalizeSpiderVerseMediaUrl(source.poster),
    video,
  }
}

function normalizeMediaAtlas(value: unknown): SpiderVerseSceneMedia['atlas'] {
  if (!value || typeof value !== 'object') return undefined
  const { columns, rows, index } = value as Record<string, unknown>
  if (typeof columns !== 'number' || typeof rows !== 'number' || typeof index !== 'number') return undefined
  if (![columns, rows, index].every(Number.isSafeInteger)) return undefined
  // 有界网格避免误配置生成超大合成层，非法图集仍可按普通图片回退。
  if (columns < 1 || columns > 16 || rows < 1 || rows > 16 || index < 0 || index >= columns * rows) return undefined
  return { columns, rows, index }
}

function normalizeMedia(value: unknown): Record<string, SpiderVerseSceneMedia> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const media: Record<string, SpiderVerseSceneMedia> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (Object.keys(media).length >= MAX_MEDIA_SCENES) break
    const sceneId = normalizeSpiderVerseSceneId(key)
    const normalized = sceneId ? normalizeSceneMedia(entry) : null
    if (normalized) media[sceneId] = normalized
  }
  return media
}

function normalizeSequence(value: unknown): string[] {
  const source = typeof value === 'string' ? value.split(/[\n,，、;；\s]+/) : value
  if (!Array.isArray(source)) return []
  return source
    .map((entry) => normalizeSpiderVerseSceneId(entry))
    .filter(Boolean)
    .slice(0, MAX_SEQUENCE_LENGTH)
}

function normalizeQuotes(value: unknown): SpiderVerseRenderConfig['quotes'] {
  if (value === false) return false
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const quotes: Record<string, ShotQuote | null> = {}
  for (const [key, entry] of Object.entries(value).slice(0, MAX_MEDIA_SCENES)) {
    const id = normalizeSpiderVerseSceneId(key)
    if (!id) continue
    if (entry === null || entry === false) { quotes[id] = null; continue }
    const quote = typeof entry === 'string' ? { text: entry } : entry as Partial<ShotQuote> | null
    if (!quote || typeof quote !== 'object' || !text(quote.text)) continue
    // 字幕按纯文本渲染，并限制长度以保证小屏可读，不接受富文本内容。
    quotes[id] = { text: text(quote.text).slice(0, 160), original: text(quote.original).slice(0, 200), speaker: text(quote.speaker).slice(0, 80), source: text(quote.source).slice(0, 120) }
  }
  return quotes
}

/** 把任意来源（服务端配置、本地设置、构建期默认值）的输入收敛成一份可直接消费的配置。 */
export function resolveSpiderVerseRenderConfig(input: SpiderVerseRenderConfigInput): SpiderVerseRenderConfig {
  const source = input && typeof input === 'object' ? input : {}
  const mode = SPIDER_VERSE_RENDER_MODES.find((item) => item === source.mode)
  const grade = SPIDER_VERSE_GRADES.find((item) => item === source.grade)
  const duration = Number(source.durationMs)
  const quotes = normalizeQuotes(source.quotes)
  return {
    ...(Number.isFinite(duration) && duration > 0 ? { durationMs: Math.min(10_000, Math.max(1_200, duration)) } : {}),
    ...(quotes !== undefined ? { quotes } : {}),
    grade: grade ?? DEFAULT_SPIDER_VERSE_GRADE,
    media: normalizeMedia(source.media),
    mode: mode ?? DEFAULT_SPIDER_VERSE_RENDER_MODE,
    pack: normalizeShotPackId(source.pack) || DEFAULT_SHOT_PACK,
    sequence: normalizeSequence(source.sequence),
  }
}

export const DEFAULT_SPIDER_VERSE_RENDER_CONFIG: SpiderVerseRenderConfig = Object.freeze(
  resolveSpiderVerseRenderConfig(null),
)

/** 取某个场景实际生效的素材；别名与原型 id 互认，未配置时返回 null。 */
export function spiderVerseSceneMedia(config: SpiderVerseRenderConfig, sceneId: string) {
  if (config.mode !== 'media') return null
  for (const id of shotIdEquivalents(sceneId)) {
    const media = Object.hasOwn(config.media, id) ? config.media[id] : null
    if (media) return media
  }
  return null
}

/** 台词与媒体独立，原片加载失败、纯矢量模式也能保留文字与出处。 */
export function spiderVerseSceneQuote(config: SpiderVerseRenderConfig, scene: string, fallback?: ShotQuote) {
  if (config.quotes === false) return null
  for (const id of [scene, ...shotIdEquivalents(scene)]) {
    if (config.quotes && Object.hasOwn(config.quotes, id)) return config.quotes[id]
  }
  return fallback ?? null
}

export type SpiderVerseBackgroundBinding = {
  effectBeat: number | null
  effectScene?: string
  id?: number
  thumbnailUrl?: string
  url: string
  weight?: number
}

function bindingWeight(asset: SpiderVerseBackgroundBinding) {
  const weight = Number(asset.weight)
  return Number.isFinite(weight) ? weight : 0
}

/**
 * 把背景库里「第几下 + 附带分镜」的绑定收成特效配置。同一拍多张图时取权重更高者，
 * 权重相同取 id 更大者；同一分镜被多拍占用时同样按权重决胜。
 */
export function spiderVerseConfigFromBackgroundBindings(
  assets: readonly SpiderVerseBackgroundBinding[],
): Pick<SpiderVerseRenderConfig, 'media' | 'mode' | 'sequence'> | null {
  if (!assets.length) return null
  const chosen = new Map<number, SpiderVerseBackgroundBinding>()
  for (const asset of assets) {
    const beat = normalizeSpiderVerseEffectBeat(asset.effectBeat)
    if (!beat) continue
    const current = chosen.get(beat)
    if (!current || bindingWeight(asset) > bindingWeight(current) || (bindingWeight(asset) === bindingWeight(current) && (asset.id ?? 0) > (current.id ?? 0))) {
      chosen.set(beat, asset)
    }
  }
  if (!chosen.size) return null

  const maxBeat = Math.max(SPIDER_VERSE_BUILTIN_SEQUENCE.length, ...chosen.keys())
  const sequence = Array.from({ length: maxBeat }, (_, index) => SPIDER_VERSE_BUILTIN_SEQUENCE[index % SPIDER_VERSE_BUILTIN_SEQUENCE.length])
  const media: Record<string, SpiderVerseSceneMedia> = {}
  const sceneWeight = new Map<string, number>()
  for (const [beat, asset] of [...chosen.entries()].sort((left, right) => left[0] - right[0])) {
    const index = beat - 1
    const scene = normalizeSpiderVerseSceneId(asset.effectScene) || sequence[index]
    sequence[index] = scene
    const image = normalizeSpiderVerseMediaUrl(asset.url)
    if (!image) continue
    const weight = bindingWeight(asset)
    if ((sceneWeight.get(scene) ?? -1) > weight) continue
    sceneWeight.set(scene, weight)
    media[scene] = {
      fit: 'cover',
      image,
      opacity: 1,
      poster: normalizeSpiderVerseMediaUrl(asset.thumbnailUrl),
      video: '',
    }
  }
  if (!Object.keys(media).length) return null
  return { mode: 'media', media, sequence }
}
