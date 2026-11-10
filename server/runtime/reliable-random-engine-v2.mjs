import { createHmac } from 'node:crypto'
import { createExactWeightedPool } from '../../shared/exactWeightedV1.mjs'
import { normalizeReliableConfig } from './reliable-random-engine.mjs'

// v2 沿用已冻结的 v1 规则校验；精确权重和字节流也按版本冻结，保证历史逐次一致。
export { initialReliableState, normalizeReliableConfig } from './reliable-random-engine.mjs'
export const RELIABLE_RANDOM_ALGORITHM = 'reliable-v2'

export function executeReliableDraw(input, previous, seed) {
  const config = normalizeReliableConfig(input, { maxCandidates: 1_000_000 })
  const state = normalizeState(previous, config)
  if (typeof seed !== 'string' || !seed.length || seed.length > 512) throw new Error('重演随机种子无效')
  const counts = new Map(Object.entries(state.winCounts))
  const keyOf = (candidate) => candidate[config.keyMode]
  const capacity = (key) => Object.hasOwn(config.capacities, key) ? config.capacities[key] : config.maxWinsPerKey || Infinity
  const groups = new Map()
  config.candidates.forEach((candidate, index) => {
    const key = keyOf(candidate)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(index)
  })
  const available = new Map()
  for (const [key, indexes] of groups) {
    if (indexes.some((index) => config.candidates[index].weight > 0)) available.set(key, capacity(key) - (counts.get(key) ?? 0))
  }
  const slots = [...available.values()].reduce((sum, remaining) => sum + Math.min(config.allowRepeat ? config.count : 1, Math.max(0, remaining)), 0)
  if (slots < config.count) throw new Error('剩余候选容量不足，无法完整生成本轮结果')
  const targets = new Set(config.guarantee.targetKeys)
  const guaranteed = config.guarantee.enabled && state.missRounds >= config.guarantee.afterMisses - 1
  const weights = config.candidates.map((candidate) => (available.get(keyOf(candidate)) ?? 0) > 0 ? candidate.weight : 0)
  const pool = createExactWeightedPool(weights)
  const targetPool = guaranteed ? createExactWeightedPool(weights.map((weight, index) => targets.has(keyOf(config.candidates[index])) ? weight : 0)) : null
  if (guaranteed && targetPool.total() === 0n) throw new Error('必中目标已无可用容量或有效权重，本轮未执行')
  const nextBytes = createVersionedRandomBytes(seed)
  const selections = []
  for (let index = 0; index < config.count; index += 1) {
    const selected = config.candidates[(guaranteed && index === 0 ? targetPool : pool).pick(nextBytes)]
    const key = keyOf(selected)
    counts.set(key, (counts.get(key) ?? 0) + 1)
    selections.push(selected)
    if (!config.allowRepeat || counts.get(key) >= capacity(key)) {
      for (const position of groups.get(key)) { pool.remove(position); targetPool?.remove(position) }
    }
  }
  const hit = selections.some((candidate) => targets.has(keyOf(candidate)))
  return { algorithm: RELIABLE_RANDOM_ALGORITHM, selections, values: selections.map((item) => item.value),
    itemIds: selections.map((item) => item.id), guaranteed,
    nextState: { round: state.round + 1, winCounts: Object.fromEntries(counts),
      missRounds: config.guarantee.enabled && !hit ? state.missRounds + 1 : 0 } }
}

function normalizeState(value, config) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('抽奖状态必须是普通对象')
  const round = integer(value.round, '已完成轮数', Math.floor(Number.MAX_SAFE_INTEGER / 1000) - 1)
  const missRounds = integer(value.missRounds, '连续未中轮数', round)
  const counts = value.winCounts
  if (!counts || typeof counts !== 'object' || Array.isArray(counts) || ![Object.prototype, null].includes(Object.getPrototypeOf(counts))) throw new Error('命中统计必须是普通对象')
  const keys = new Set(config.candidates.map((candidate) => candidate[config.keyMode]))
  let total = 0
  const winCounts = Object.fromEntries(Object.entries(counts).map(([key, value]) => {
    if (!keys.has(key)) throw new Error('命中统计包含不存在的候选')
    const count = integer(value, '累计命中次数', Number.MAX_SAFE_INTEGER)
    const cap = Object.hasOwn(config.capacities, key) ? config.capacities[key] : config.maxWinsPerKey || Infinity
    if (count > cap) throw new Error('命中统计超过候选容量')
    total += count
    return [key, count]
  }))
  if (total !== round * config.count) throw new Error('命中统计与完成轮数不一致')
  return { round, winCounts, missRounds }
}

function integer(value, label, max) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new Error(`${label}必须为 0 至 ${max} 的整数`)
  return value
}

function createVersionedRandomBytes(seed) {
  let block = Buffer.alloc(0), offset = 0, counter = 0n
  return (size) => {
    const bytes = new Uint8Array(size)
    let written = 0
    while (written < size) {
      if (offset === block.length) {
        if (counter > 0xffffffffffffffffn) throw new Error('版本化随机字节流已耗尽')
        block = createHmac('sha256', seed).update(`reliable-v2:${counter++}`).digest()
        offset = 0
      }
      const length = Math.min(size - written, block.length - offset)
      bytes.set(block.subarray(offset, offset + length), written)
      written += length
      offset += length
    }
    return bytes
  }
}