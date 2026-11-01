import atlasImage from '../assets/effects/spider-verse-cinematic.webp'
import { shotIdEquivalents } from '../../shared/shotGrammar.mjs'
import { spiderVerseSceneMedia, type SpiderVerseRenderConfig, type SpiderVerseSceneMedia } from './spiderVerseRenderConfig'
import { spiderVerseQuoteMedia } from './spiderVerseQuoteMedia'

function frame(index: number): SpiderVerseSceneMedia {
  return { atlas: { columns: 3, rows: 3, index }, fit: 'cover', image: atlasImage, opacity: 1, poster: '', video: '' }
}

// 九拍共用一张图集，仅在点击或打开展台后请求；映射不进入首屏配置模块。
const scenes: Record<string, SpiderVerseSceneMedia> = {
  sense: frame(0), swing: frame(1), threat: frame(2), clash: frame(3), kiss: frame(4),
  boss: frame(5), rest: frame(6), breakthrough: frame(7), girlfriend: frame(8),
}
const variants: Record<string, SpiderVerseSceneMedia> = { 'spider-3': scenes.breakthrough }

/** 自有素材优先，内置写实画面仅属于蜘蛛侠主题；矢量模式与其他主题保持独立。 */
export function spiderVerseCinematicMedia(config: SpiderVerseRenderConfig, sceneId: string, variant?: string) {
  if (config.mode === 'vector') return null
  const configured = spiderVerseSceneMedia(config, sceneId)
  if (configured) return configured
  if (config.pack === 'spider-quotes') return spiderVerseQuoteMedia(sceneId)
  if (config.pack !== 'spider-verse') return null
  const ids = shotIdEquivalents(sceneId)
  for (const id of ids) {
    if (Object.hasOwn(scenes, id)) return variant && Object.hasOwn(variants, variant) ? variants[variant] : scenes[id]
  }
  return null
}