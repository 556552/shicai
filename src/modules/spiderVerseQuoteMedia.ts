import responsibility from '../assets/effects/quotes/responsibility.mp4'
import responsibilityPoster from '../assets/effects/quotes/responsibility.webp'
import mask from '../assets/effects/quotes/mask.mp4'
import maskPoster from '../assets/effects/quotes/mask.webp'
import faith from '../assets/effects/quotes/leap-of-faith.mp4'
import faithPoster from '../assets/effects/quotes/leap-of-faith.webp'
import together from '../assets/effects/quotes/brotherhood.mp4'
import togetherPoster from '../assets/effects/quotes/brotherhood.webp'
import type { SpiderVerseSceneMedia } from './spiderVerseRenderConfig'

function clip(video: string, poster: string): SpiderVerseSceneMedia {
  return { video, poster, image: poster, fit: 'contain', opacity: 1 }
}

// 仅随特效/展台加载 URL，实际只请求当前幕；静帧用于减弱动态与视频首帧占位。
const scenes: Record<string, SpiderVerseSceneMedia> = {
  'quote-responsibility': clip(responsibility, responsibilityPoster),
  'quote-mask': clip(mask, maskPoster),
  'quote-faith': clip(faith, faithPoster),
  'quote-together': clip(together, togetherPoster),
}

export function spiderVerseQuoteMedia(scene: string) {
  return Object.hasOwn(scenes, scene) ? scenes[scene] : null
}