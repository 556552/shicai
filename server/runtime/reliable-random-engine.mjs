import { createHmac } from 'node:crypto'

// 历史重演依赖此版本的全部规则和随机流；以后新增算法必须保留 v1，不能就地改变行为。
export const RELIABLE_RANDOM_ALGORITHM = 'reliable-v1'
const MAX_CANDIDATES = 1_000_000
const MAX_COUNT = 1000
const MAX_CAPACITY = 100_000

export function normalizeReliableConfig(input, { maxCandidates = 5000 } = {}) {
  const source = record(input, '抽奖配置')
  const limit = integer(maxCandidates, '候选上限', 1, MAX_CANDIDATES)
  if (!Array.isArray(source.candidates) || !source.candidates.length || source.candidates.length > limit) throw new Error(`候选数量必须为 1 至 ${limit}`)
  const ids = new Set()
  const budget = { nodes: 100_000, text: 16 * 1024 * 1024 }
  const candidates = source.candidates.map((value) => {
    const candidate = record(value, '候选')
    const id = identity(candidate.id, '候选 ID')
    if (ids.has(id)) throw new Error(`候选 ID 重复：${id}`)
    ids.add(id)
    const weight = candidate.weight === undefined ? 1 : candidate.weight
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1_000_000) throw new Error('候选权重必须为 0 至 1000000 的有限数值')
    if (typeof candidate.value !== 'string' || !candidate.value.trim()) throw new Error('候选内容不能为空')
    const item = candidate.item === undefined ? undefined : cloneJson(candidate.item, budget)
    return { id, value: cloneJson(candidate.value, budget), weight,
      uniqueKey: candidate.uniqueKey === undefined ? id : identity(candidate.uniqueKey, '候选唯一键'),
      ...(item === undefined ? {} : { item }) }
  })
  const keyMode = source.keyMode ?? 'uniqueKey'
  if (!['id', 'uniqueKey'].includes(keyMode)) throw new Error('去重身份必须为 id 或 uniqueKey')
  const keys = new Set(candidates.map((candidate) => candidate[keyMode]))
  const capacities = Object.fromEntries(Object.entries(record(source.capacities ?? {}, '候选容量')).map(([key, capacity]) => {
    if (!keys.has(key)) throw new Error(`容量对应的候选不存在：${key}`)
    return [key, integer(capacity, '候选容量', 0, MAX_CAPACITY)]
  }))
  const guarantee = record(source.guarantee ?? {}, '强制必中配置')
  const targetKeys = guarantee.targetKeys ?? []
  if (!Array.isArray(targetKeys) || targetKeys.length > limit) throw new Error('必中目标数量无效')
  const targets = [...new Set(targetKeys.map((key) => identity(key, '必中目标')))]
  if (targets.some((key) => !keys.has(key))) throw new Error('必中目标不属于当前候选池')
  const enabled = boolean(guarantee.enabled, false, '强制必中开关')
  if (enabled && !targets.length) throw new Error('启用强制必中时至少选择一个目标')
  return { candidates, count: integer(source.count ?? 1, '单轮数量', 1, MAX_COUNT),
    allowRepeat: boolean(source.allowRepeat, false, '单轮重复开关'), keyMode,
    // 默认容量的 0 表示不限；单项覆盖的 0 明确表示零库存。
    maxWinsPerKey: integer(source.maxWinsPerKey ?? 1, '每项总命中上限', 0, MAX_CAPACITY), capacities,
    guarantee: { enabled, afterMisses: integer(guarantee.afterMisses ?? 10, '必中间隔', 1, MAX_CAPACITY), targetKeys: targets } }
}

export function initialReliableState() {
  return { round: 0, winCounts: {}, missRounds: 0 }
}

export function executeReliableDraw(input, previous, seed) {
  // 预算由创建入口限制；重演允许读取当时已接受的大池，不能受后来调小的部署限额影响。
  const config = normalizeReliableConfig(input, { maxCandidates: MAX_CANDIDATES })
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
  const pool = weightedPool(weights)
  const targetPool = weightedPool(weights.map((weight, index) => targets.has(keyOf(config.candidates[index])) ? weight : 0))
  if (guaranteed && targetPool.total() <= 0) throw new Error('必中目标已无可用容量或有效权重，本轮未执行')
  const random = createVersionedRandom(seed)
  const selections = []
  for (let index = 0; index < config.count; index += 1) {
    const selected = config.candidates[(guaranteed && index === 0 ? targetPool : pool).pick(random())]
    const key = keyOf(selected)
    counts.set(key, (counts.get(key) ?? 0) + 1)
    selections.push(selected)
    if (!config.allowRepeat || counts.get(key) >= capacity(key)) {
      for (const position of groups.get(key)) { pool.remove(position); targetPool.remove(position) }
    }
  }
  const hit = selections.some((candidate) => targets.has(keyOf(candidate)))
  return { algorithm: RELIABLE_RANDOM_ALGORITHM, selections, values: selections.map((item) => item.value),
    itemIds: selections.map((item) => item.id), guaranteed,
    nextState: { round: state.round + 1, winCounts: Object.fromEntries(counts),
      missRounds: config.guarantee.enabled && !hit ? state.missRounds + 1 : 0 } }
}

function normalizeState(value, config) {
  const source = record(value, '抽奖状态')
  const round = integer(source.round, '已完成轮数', 0, Math.floor(Number.MAX_SAFE_INTEGER / MAX_COUNT) - 1)
  const missRounds = integer(source.missRounds, '连续未中轮数', 0, round)
  const keys = new Set(config.candidates.map((candidate) => candidate[config.keyMode]))
  let total = 0
  const winCounts = Object.fromEntries(Object.entries(record(source.winCounts, '命中统计')).map(([key, value]) => {
    if (!keys.has(key)) throw new Error('命中统计包含不存在的候选')
    const count = integer(value, '累计命中次数', 0, Number.MAX_SAFE_INTEGER)
    const cap = Object.hasOwn(config.capacities, key) ? config.capacities[key] : config.maxWinsPerKey || Infinity
    if (count > cap) throw new Error('命中统计超过候选容量')
    total += count
    return [key, count]
  }))
  if (total !== round * config.count) throw new Error('命中统计与完成轮数不一致')
  return { round, winCounts, missRounds }
}

function weightedPool(weights) {
  const size = 2 ** Math.ceil(Math.log2(weights.length))
  const tree = new Float64Array(size * 2)
  tree.set(weights, size)
  for (let index = size - 1; index; index -= 1) tree[index] = tree[index * 2] + tree[index * 2 + 1]
  return { total: () => tree[1],
    remove(position) {
      let index = size + position
      tree[index] = 0
      // 从子节点重算，避免减掉极大权重后把仍可选的微小权重一起舍入丢失。
      while ((index = Math.floor(index / 2))) tree[index] = tree[index * 2] + tree[index * 2 + 1]
    },
    pick(random) {
      if (!(tree[1] > 0)) throw new Error('候选有效权重不足，本轮未执行')
      let target = random * tree[1], index = 1
      while (index < size) {
        const left = index * 2
        if (target < tree[left] || tree[left + 1] === 0) index = left
        else { target -= tree[left]; index = left + 1 }
      }
      if (!(tree[index] > 0)) throw new Error('候选权重精度不足，请调整权重比例')
      return index - size
    } }
}

function createVersionedRandom(seed) {
  let block = Buffer.alloc(0), offset = 0, counter = 0
  return () => {
    if (offset >= block.length) { block = createHmac('sha256', seed).update(`reliable-v1:${counter++}`).digest(); offset = 0 }
    const high = block.readUInt32BE(offset) >>> 11
    const low = block.readUInt32BE(offset + 4)
    offset += 8
    return (high * 0x100000000 + low) / 0x20000000000000
  }
}

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error(`${label} 必须是普通对象`)
  return value
}

function identity(value, label) {
  const text = typeof value === 'string' ? value : Number.isSafeInteger(value) ? String(value) : ''
  if (!text.trim() || text.length > 200) throw new Error(`${label} 必须为 1 至 200 字符`)
  return text
}

function integer(value, label, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${label} 必须为 ${min} 至 ${max} 的整数`)
  return value
}

function boolean(value, fallback, label) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new Error(`${label} 必须为布尔值`)
  return value
}

function cloneJson(value, budget, depth = 0) {
  if (--budget.nodes < 0 || depth > 12) throw new Error('候选附加数据超过结构预算')
  if (typeof value === 'string') {
    budget.text -= Buffer.byteLength(value)
    if (budget.text < 0) throw new Error('候选内容超过文本预算')
    return value
  }
  if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value
  if (Array.isArray(value)) return value.map((item) => cloneJson(item, budget, depth + 1))
  const source = record(value, '候选附加数据')
  return Object.fromEntries(Object.entries(source).map(([key, item]) => {
    cloneJson(key, budget, depth + 1)
    return [key, cloneJson(item, budget, depth + 1)]
  }))
}