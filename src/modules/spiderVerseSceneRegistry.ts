import type { ReactNode } from 'react'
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
export function registerSpiderVerseScene(sceneId: string, definition: SpiderVerseSceneDefinition) {
  const normalized = normalizeSpiderVerseSceneId(sceneId)
  if (!normalized) return false
  scenes.set(normalized, definition)
  return true
}

export function spiderVerseSceneDefinition(sceneId: string) {
  return scenes.get(sceneId) ?? null
}

export function registeredSpiderVerseScenes() {
  return [...scenes.keys()]
}
