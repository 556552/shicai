import type { ReactNode } from 'react'
import { DEFAULT_SHOT_PACK, normalizeShotPackId, shotIdEquivalents } from '../../shared/shotGrammar.mjs'
import { normalizeSpiderVerseSceneId } from './spiderVerseRenderConfig'

export type SpiderVerseSceneContext = {
  /** 分镜在整段编排中的位置，供同一场景区分普通与高潮变体。 */
  sequenceStep: number
}

export type SpiderVerseSceneArt = (context: SpiderVerseSceneContext) => ReactNode

export type SpiderVerseSceneDefinition = {
  /** 该场景的美术层。 */
  art: SpiderVerseSceneArt
  /** 是否叠加毒液电弧；默认关闭。 */
  venomArcs?: boolean
  /** 可选的分镜变体标记，输出到 data-scene-variant 供样式与验收使用。 */
  variant?: (context: SpiderVerseSceneContext) => string | undefined
  /** 是否铺满屏的蛛网／速度线图层；静场分镜可以关掉。默认开启。 */
  webField?: boolean
}

const scenes = new Map<string, SpiderVerseSceneDefinition>()

/**
 * 登记一个分镜。内置九拍在特效模块加载时注册，之后想补新的手绘场景只需再调一次
 * 本函数，再把场景 id 写进编排配置即可，无需改动特效组件本身。
 */
export function registerSpiderVerseScene(sceneId: string, definition: SpiderVerseSceneDefinition, packId?: string) {
  const normalized = normalizeSpiderVerseSceneId(sceneId)
  if (!normalized) return false
  const pack = normalizeShotPackId(packId)
  const key = pack && pack !== DEFAULT_SHOT_PACK ? `${pack}:${normalized}` : normalized
  scenes.set(key, definition)
  return true
}

/**
 * 按包取矢量定义。未加包前缀的登记只属于默认蜘蛛侠包，避免 noir 的 high-hold
 * 误用蛛网停泊那套角色画。
 */
export function spiderVerseSceneDefinition(sceneId: string, packId?: string) {
  const normalized = normalizeSpiderVerseSceneId(sceneId)
  if (!normalized) return null
  const pack = normalizeShotPackId(packId) || DEFAULT_SHOT_PACK
  const namespaced = scenes.get(`${pack}:${normalized}`)
  if (namespaced) return namespaced
  if (pack !== DEFAULT_SHOT_PACK) return null
  for (const id of shotIdEquivalents(normalized)) {
    const found = scenes.get(id)
    if (found) return found
  }
  return null
}

export function registeredSpiderVerseScenes() {
  return [...scenes.keys()]
}
