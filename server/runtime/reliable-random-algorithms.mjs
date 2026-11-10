import { executeReliableDraw as executeV1 } from './reliable-random-engine.mjs'
import { executeReliableDraw as executeV2 } from './reliable-random-engine-v2.mjs'
export { initialReliableState, normalizeReliableConfig } from './reliable-random-engine.mjs'

export const RELIABLE_RANDOM_ALGORITHM = 'reliable-v2'
const algorithms = new Map([['reliable-v1', executeV1], ['reliable-v2', executeV2]])
export const supportsReliableAlgorithm = (algorithm) => algorithms.has(algorithm)

// 每次新执行使用当前版本；已保存快照必须显式指定原版本，绝不悄悄重算旧中奖。
export function executeReliableDraw(config, state, seed, algorithm = RELIABLE_RANDOM_ALGORITHM) {
  const execute = algorithms.get(algorithm)
  if (!execute) throw new Error('不支持该历史抽取算法版本')
  return execute(config, state, seed)
}