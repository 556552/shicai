import { randomBytes } from 'node:crypto'
import { safeOptionalNumber as safeNumber } from './utils/numbers.mjs'
import { isPlainObject as isRecord } from './utils/validation.mjs'

export const RANDOM_ENGINE_VERSION = 'weighted-v3'

const DEFAULT_RANDOM_RULE = { count: 1, allowRepeat: false }
const MAX_RANDOM_SELECTION_COUNT = 10_000
const MAX_RANDOM_WEIGHT = 1_000_000
const MAX_RANDOM_POOL_SNAPSHOT = 10_000

// 中文注释：是什么：generateRandomSelection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generateRandomSelection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function generateRandomSelection(rule = DEFAULT_RANDOM_RULE, candidates = [], previous = {}) {
  const normalizedRule = normalizeRule(rule)
  const prepared = prepareRandomPool(normalizedRule, candidates, previous)
  const count = normalizedRule.count
  const pool = normalizedRule.allowRepeat ? prepared.pool : prepared.uniquePool

  if (!prepared.pool.length) throw new Error('没有可随机抽取的素材')
  if (!pool.length) throw new Error('当前随机策略没有可用素材')
  if (!normalizedRule.allowRepeat && count > pool.length) {
    throw new Error(`不重复模式最多生成 ${pool.length} 条`)
  }

  const random = normalizedRule.seed ? createSeededRandom(normalizedRule.seed) : randomFloat
  const selections = normalizedRule.allowRepeat
    ? pickWithRepeat(pool, count, random)
    : weightedSampleWithoutRepeat(pool, count, random)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const sourceGroups = new Set(prepared.pool.map((item) => item.groupId).filter((id) => id !== null))
  const meta = {
    algorithm: RANDOM_ENGINE_VERSION,
    generatedAt: new Date().toISOString(),
    engine: normalizedRule.engine ?? 'server',
    rng: normalizedRule.seed ? 'seeded' : 'crypto',
    allowRepeat: normalizedRule.allowRepeat,
    weightMode: normalizedRule.weightMode,
    fairnessMode: normalizedRule.fairness.enabled ? normalizedRule.fairness.mode : 'off',
    excludeScope: normalizedRule.excludeScope,
    filters: compactCandidateFilters(normalizedRule.filters),
    mixedMode: normalizedRule.weightMode === 'groupRatio',
    candidateCount: prepared.pool.length,
    uniqueCandidateCount: prepared.uniquePool.length,
    sourceGroupCount: sourceGroups.size || 1,
    seed: normalizedRule.seed || undefined,
    excludePreviousResult: normalizedRule.excludePrevious || undefined,
    poolHash: fingerprintPool(prepared.pool),
    poolSnapshot: snapshotPool(prepared.pool),
    selectionPoolSnapshot: snapshotPool(pool),
    diagnostics: prepared.diagnostics,
  }

  return {
    selections,
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    values: selections.map((selection) => selection.value),
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    itemIds: selections.map((selection) => selection.id),
    meta,
    diagnostics: prepared.diagnostics,
  }
}

// 中文注释：是什么：randomFloat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 randomFloat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function randomFloat() {
  try {
    if (globalThis.crypto?.getRandomValues) {
      const array = new Uint32Array(1)
      globalThis.crypto.getRandomValues(array)
      return array[0] / 0x100000000
    }
  } catch {
    return randomBytes(4).readUInt32BE(0) / 0x100000000
  }

  return randomBytes(4).readUInt32BE(0) / 0x100000000
}

// 中文注释：是什么：createSeededRandom 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createSeededRandom 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function createSeededRandom(seed) {
  let state = hashSeed(candidateText(seed))
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000
  }
}

// 中文注释：是什么：hashSeed 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hashSeed 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hashSeed(seed) {
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash || 0x9e3779b9
}

// 中文注释：是什么：safeRandomUnit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeRandomUnit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeRandomUnit(random) {
  let value
  try {
    value = random()
  } catch {
    return 0
  }
  if (Number.isNaN(value)) return 0
  if (value === Number.POSITIVE_INFINITY) return 1 - Number.EPSILON
  if (!Number.isFinite(value)) return 0
  if (value <= 0) return 0
  if (value >= 1) return 1 - Number.EPSILON
  return value
}

// 中文注释：是什么：normalizeRandomWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRandomWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRandomWeight(value) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

// 中文注释：是什么：normalizeRule 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRule 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRule(rule = DEFAULT_RANDOM_RULE) {
  const safeRule = isRecord(rule) ? rule : DEFAULT_RANDOM_RULE
  const fairness = normalizeFairness(safeRule.fairness)
  return {
    count: normalizeSelectionCount(safeRule.count),
    allowRepeat: Boolean(safeRule.allowRepeat),
    seed: candidateText(safeRule.seed).trim() || undefined,
    weightMode: ['item', 'groupRatio', 'equal'].includes(safeRule.weightMode) ? safeRule.weightMode : 'item',
    groupRatios: normalizeGroupRatios(safeRule.groupRatios),
    filters: normalizeCandidateFilters(safeRule.filters),
    excludePrevious: Boolean(safeRule.excludePrevious),
    excludeScope: ['itemId', 'uniqueKey', 'both'].includes(safeRule.excludeScope) ? safeRule.excludeScope : 'itemId',
    fairness,
    engine: safeRule.engine === 'client' ? 'client' : 'server',
  }
}

// 中文注释：是什么：normalizeFairness 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFairness 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFairness(fairness = {}) {
  const safeFairness = isRecord(fairness) ? fairness : {}
  const mode = ['off', 'cooldown', 'decay', 'pity', 'balanced'].includes(safeFairness.mode)
    ? safeFairness.mode
    : 'off'
  return {
    enabled: Boolean(safeFairness.enabled && mode !== 'off'),
    mode,
    cooldownRounds: Math.max(0, Math.floor(safeNumber(safeFairness.cooldownRounds) ?? 1)),
    recentPenalty: clamp(safeNumber(safeFairness.recentPenalty) ?? 0.5, 0, 0.95),
    longMissedBoost: clamp(safeNumber(safeFairness.longMissedBoost) ?? 0.2, 0, 10),
    maxBoost: clamp(safeNumber(safeFairness.maxBoost) ?? 3, 1, MAX_RANDOM_WEIGHT),
    pityAfterMisses: Math.max(1, Math.floor(safeNumber(safeFairness.pityAfterMisses) ?? 8)),
  }
}

// 中文注释：是什么：prepareRandomPool 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 prepareRandomPool 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function prepareRandomPool(rule, candidates, previous) {
  const safeCandidates = Array.isArray(candidates) ? candidates : []
  const safePrevious = isRecord(previous) ? previous : {}
  const previousItemIds = toStringSet(safePrevious.selectedItemIds)
  const previousUniqueKeys = toStringSet(safePrevious.selectedUniqueKeys)
  const groupTotals = groupWeightTotals(safeCandidates, rule)
  const diagnostics = {
    inputCount: safeCandidates.length,
    disabledCount: 0,
    emptyValueCount: 0,
    filterExcludedCount: 0,
    zeroWeightCount: 0,
    groupRatioExcludedCount: 0,
    previousExcludedCount: 0,
    fairnessExcludedCount: 0,
    effectiveCandidateCount: 0,
    uniqueCandidateCount: 0,
  }

  const pool = safeCandidates
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((candidate, order) => ({ candidate, order }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter(({ candidate }) => {
      if (!isRecord(candidate)) {
        diagnostics.emptyValueCount += 1
        return false
      }
      if (candidate.enabled === false) {
        diagnostics.disabledCount += 1
        return false
      }
      if (!candidateText(candidate.value).trim()) {
        diagnostics.emptyValueCount += 1
        return false
      }
      if (!candidateMatchesFilters(candidate, rule.filters)) {
        diagnostics.filterExcludedCount += 1
        return false
      }
      return true
    })
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map(({ candidate, order }) => {
      const value = candidateText(candidate.value)
      const baseWeight = baseCandidateWeight(candidate, rule, groupTotals)
      const groupRatio = groupRatioFor(rule, candidate.groupId)
      const uniqueKey = candidateText(candidate.uniqueKey).trim() || `${candidateText(candidate.groupId) || 'none'}:${value}`
      const fairnessMultiplier = fairnessMultiplierFor(
        candidate,
        uniqueKey,
        rule.fairness,
        safePrevious,
        previousItemIds,
        previousUniqueKeys,
      )
      const effectiveWeight = rule.weightMode === 'equal' ? fairnessMultiplier : baseWeight * fairnessMultiplier
      return {
        id: normalizedCandidateId(candidate.id),
        groupId: normalizedGroupId(candidate.groupId),
        value,
        weight: effectiveWeight,
        uniqueKey,
        item: candidate.item,
        baseWeight,
        effectiveWeight,
        fairnessMultiplier,
        order,
        groupRatio,
      }
    })
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((candidate) => {
      if (candidate.groupRatio <= 0) {
        diagnostics.groupRatioExcludedCount += 1
        return false
      }
      if (candidate.baseWeight <= 0) {
        diagnostics.zeroWeightCount += 1
        return false
      }
      if (isPreviousExcluded(candidate, rule, previousItemIds, previousUniqueKeys)) {
        diagnostics.previousExcludedCount += 1
        return false
      }
      if (candidate.effectiveWeight <= 0) {
        diagnostics.fairnessExcludedCount += 1
        return false
      }
      return true
    })
    .sort(stableCandidateSort)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map(({ groupRatio: _groupRatio, ...candidate }) => candidate)

  const uniquePool = aggregateUniqueCandidates(pool)
  diagnostics.effectiveCandidateCount = pool.length
  diagnostics.uniqueCandidateCount = uniquePool.length
  return { pool, uniquePool, diagnostics }
}

// 中文注释：是什么：groupWeightTotals 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 groupWeightTotals 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function groupWeightTotals(candidates, rule) {
  const totals = new Map()
  if (rule.weightMode !== 'groupRatio') return totals

  for (const candidate of candidates) {
    if (!isRecord(candidate)) continue
    if (candidate.enabled === false || !candidateText(candidate.value).trim()) continue
    if (!candidateMatchesFilters(candidate, rule.filters)) continue
    const groupRatio = groupRatioFor(rule, candidate.groupId)
    const weight = normalizeRandomWeight(candidate.weight ?? 1)
    if (groupRatio <= 0 || weight <= 0) continue
    const groupId = normalizedGroupId(candidate.groupId)
    totals.set(groupId, (totals.get(groupId) ?? 0) + weight)
  }
  return totals
}

// 中文注释：是什么：baseCandidateWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 baseCandidateWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function baseCandidateWeight(candidate, rule, groupTotals) {
  const weight = rule.weightMode === 'equal' ? 1 : normalizeRandomWeight(candidate.weight ?? 1)
  if (weight <= 0) return 0
  if (rule.weightMode !== 'groupRatio') return weight

  const groupRatio = groupRatioFor(rule, candidate.groupId)
  const groupTotal = groupTotals.get(normalizedGroupId(candidate.groupId)) ?? 0
  return groupTotal > 0 ? (weight / groupTotal) * groupRatio : 0
}

// 中文注释：是什么：fairnessMultiplierFor 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 fairnessMultiplierFor 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function fairnessMultiplierFor(candidate, uniqueKey, fairness, previous, previousItemIds, previousUniqueKeys) {
  if (!fairness.enabled) return 1
  const itemId = candidateText(candidate.id)
  const stats = recordValue(previous.statsByItemId, itemId) ?? recordValue(previous.statsByUniqueKey, uniqueKey)
  const recent = previousItemIds.has(itemId) ||
    previousUniqueKeys.has(uniqueKey) ||
    (safeNumber(stats?.lastHitRound) ?? Infinity) < fairness.cooldownRounds
  let multiplier = 1

  if (fairness.mode === 'cooldown' && recent) return 0
  if ((fairness.mode === 'decay' || fairness.mode === 'balanced') && recent) {
    multiplier *= 1 - fairness.recentPenalty
  }
  if (fairness.mode === 'pity' || fairness.mode === 'balanced') {
    const missRounds = Math.max(0, safeNumber(stats?.missRounds) ?? 0)
    if (missRounds >= fairness.pityAfterMisses) {
      const boost = 1 + (missRounds - fairness.pityAfterMisses + 1) * fairness.longMissedBoost
      multiplier *= Math.min(fairness.maxBoost, boost)
    }
  }

  return multiplier
}

// 中文注释：是什么：isPreviousExcluded 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isPreviousExcluded 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isPreviousExcluded(candidate, rule, previousItemIds, previousUniqueKeys) {
  if (!rule.excludePrevious) return false
  const itemId = candidateText(candidate.id)
  if (rule.excludeScope === 'itemId') return previousItemIds.has(itemId)
  if (rule.excludeScope === 'uniqueKey') return previousUniqueKeys.has(candidate.uniqueKey)
  return previousItemIds.has(itemId) || previousUniqueKeys.has(candidate.uniqueKey)
}

// 中文注释：是什么：aggregateUniqueCandidates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 aggregateUniqueCandidates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function aggregateUniqueCandidates(pool) {
  const values = new Map()
  for (const item of pool) {
    const current = values.get(item.uniqueKey)
    if (current) {
      current.weight += item.weight
      current.effectiveWeight += item.effectiveWeight
      continue
    }
    values.set(item.uniqueKey, { ...item })
  }
  return [...values.values()]
}

// 中文注释：是什么：createWeightedSampler 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createWeightedSampler 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function createWeightedSampler(items, random) {
  const pool = items
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => ({ item, weight: boundedPositiveWeight(item.weight) }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((entry) => entry.weight > 0)
  const cumulativeWeights = []
  let totalWeight = 0
  for (const entry of pool) {
    totalWeight += entry.weight
    cumulativeWeights.push(totalWeight)
  }

  return {
    // 中文注释：是什么：pick 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pick 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    pick() {
      if (!items.length) throw new Error('没有可随机抽取的素材')
      if (!pool.length || totalWeight <= 0) throw new Error('当前随机策略没有可用素材')

      const cursor = safeRandomUnit(random) * totalWeight
      let left = 0
      let right = cumulativeWeights.length - 1
      while (left < right) {
        const middle = Math.floor((left + right) / 2)
        if (cursor < cumulativeWeights[middle]) right = middle
        else left = middle + 1
      }
      const selected = pool[left] ?? pool[pool.length - 1]
      if (!selected) throw new Error('当前随机策略没有可用素材')
      return selected.item
    },
  }
}

// 中文注释：是什么：weightedSampleWithoutRepeat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 weightedSampleWithoutRepeat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function weightedSampleWithoutRepeat(items, count, random) {
  return items
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item, order) => ({
      item,
      order,
      weight: boundedPositiveWeight(item.weight),
    }))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((entry) => entry.weight > 0)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((entry) => ({
      item: entry.item,
      order: entry.order,
      score: -Math.log(Math.max(Number.MIN_VALUE, safeRandomUnit(random))) / entry.weight,
    }))
    // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .sort((left, right) => left.score - right.score || left.order - right.order)
    .slice(0, count)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((entry) => entry.item)
}

// 中文注释：是什么：pickWithRepeat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickWithRepeat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pickWithRepeat(pool, count, random) {
  const sampler = createWeightedSampler(pool, random)
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return Array.from({ length: count }, () => sampler.pick())
}

// 中文注释：是什么：stableCandidateSort 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stableCandidateSort 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function stableCandidateSort(left, right) {
  return (
    (safeNumber(left.groupId) ?? 0) - (safeNumber(right.groupId) ?? 0) ||
    left.uniqueKey.localeCompare(right.uniqueKey) ||
    candidateText(left.id).localeCompare(candidateText(right.id)) ||
    left.order - right.order
  )
}

// 中文注释：是什么：fingerprintPool 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 fingerprintPool 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function fingerprintPool(pool) {
  let hash = 0x811c9dc5
  for (const item of pool) {
    const token = `${candidateText(item.id)}|${candidateText(item.groupId)}|${item.uniqueKey}|${item.weight.toFixed(8)};`
    for (let index = 0; index < token.length; index += 1) {
      hash ^= token.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193)
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

// 中文注释：是什么：snapshotPool 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 snapshotPool 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function snapshotPool(pool, limit = 200) {
  const snapshotLimit = normalizeSnapshotLimit(limit)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const items = pool.slice(0, snapshotLimit).map((item) => ({
    id: item.id,
    groupId: item.groupId,
    uniqueKey: item.uniqueKey,
    baseWeight: roundSnapshotNumber(item.baseWeight),
    effectiveWeight: roundSnapshotNumber(item.effectiveWeight),
    fairnessMultiplier: roundSnapshotNumber(item.fairnessMultiplier),
  }))
  return {
    sampleSize: items.length,
    truncatedCount: Math.max(0, pool.length - items.length),
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    totalEffectiveWeight: roundSnapshotNumber(pool.reduce((sum, item) => sum + item.effectiveWeight, 0)),
    items,
  }
}

// 中文注释：是什么：toStringSet 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toStringSet 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function toStringSet(values) {
  if (Array.isArray(values) || values instanceof Set) {
    return new Set([...values].map(candidateText))
  }
  return new Set()
}

// 中文注释：是什么：candidateText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 candidateText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function candidateText(value) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}

// 中文注释：是什么：normalizeGroupRatios 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeGroupRatios 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeGroupRatios(value) {
  if (!isRecord(value)) return undefined
  const ratios = {}
  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  Object.entries(value).forEach(([key, ratio]) => {
    const groupId = Number(key)
    if (Number.isFinite(groupId)) ratios[groupId] = normalizeRandomWeight(ratio)
  })
  return Object.keys(ratios).length ? ratios : undefined
}

// 中文注释：是什么：归一化随机池过滤条件；为什么：服务端随机需要和前端引擎使用一致的规则格式；用处：标签、类型、素材库配额和池检查；目的：让生成结果在不同运行环境中可复现。
function normalizeCandidateFilters(value) {
  const source = isRecord(value) ? value : {}
  return {
    tags: normalizeFilterTexts(source.tags),
    itemTypes: normalizeFilterTexts(source.itemTypes),
    groupIds: normalizeFilterGroupIds(source.groupIds),
    tagMatch: source.tagMatch === 'all' ? 'all' : 'any',
  }
}

function normalizeFilterTexts(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((item) => candidateText(item).trim().replace(/^#+/, '').toLowerCase()).filter(Boolean))]
}

function normalizeFilterGroupIds(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(safeNumber).filter((id) => Number.isFinite(id) && id > 0))]
}

function compactCandidateFilters(filters) {
  const compact = {}
  if (filters.tags.length) compact.tags = filters.tags
  if (filters.itemTypes.length) compact.itemTypes = filters.itemTypes
  if (filters.groupIds.length) compact.groupIds = filters.groupIds
  if (filters.tags.length && filters.tagMatch === 'all') compact.tagMatch = 'all'
  return Object.keys(compact).length ? compact : undefined
}

function candidateMatchesFilters(candidate, filters) {
  if (filters.groupIds.length && !filters.groupIds.includes(normalizedGroupId(candidate.groupId) ?? 0)) return false
  const itemType = candidateText(candidate.itemType || recordValue(candidate.item, 'itemType')).trim().toLowerCase()
  if (filters.itemTypes.length && !filters.itemTypes.includes(itemType)) return false
  if (!filters.tags.length) return true

  const candidateTags = new Set([
    ...normalizeFilterTexts(candidate.tags),
    ...normalizeFilterTexts(recordValue(candidate.item, 'tags')),
  ])
  if (!candidateTags.size) return false
  return filters.tagMatch === 'all'
    ? filters.tags.every((tag) => candidateTags.has(tag))
    : filters.tags.some((tag) => candidateTags.has(tag))
}

// 中文注释：是什么：recordValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recordValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function recordValue(record, key) {
  if (!isRecord(record)) return undefined
  return record[key]
}

// 中文注释：是什么：groupRatioFor 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 groupRatioFor 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function groupRatioFor(rule, groupId) {
  const key = safeNumber(groupId)
  return normalizeRandomWeight(key === undefined ? 1 : rule.groupRatios?.[key] ?? 1)
}

// 中文注释：是什么：normalizedGroupId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedGroupId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizedGroupId(groupId) {
  return safeNumber(groupId) ?? null
}

// 中文注释：是什么：normalizedCandidateId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedCandidateId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizedCandidateId(id) {
  if (typeof id === 'string') return id
  if (typeof id === 'number' && Number.isFinite(id)) return id
  return candidateText(id)
}

// 中文注释：是什么：normalizeSelectionCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSelectionCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSelectionCount(value) {
  const count = Math.floor(safeNumber(value) ?? 1)
  if (!Number.isFinite(count)) return 1
  return Math.min(MAX_RANDOM_SELECTION_COUNT, Math.max(1, count))
}

// 中文注释：是什么：normalizeSnapshotLimit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSnapshotLimit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSnapshotLimit(value) {
  const count = Math.floor(safeNumber(value) ?? 200)
  if (!Number.isFinite(count)) return 200
  return Math.min(MAX_RANDOM_POOL_SNAPSHOT, Math.max(0, count))
}

// 中文注释：是什么：clamp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clamp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

// 中文注释：是什么：roundSnapshotNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 roundSnapshotNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function roundSnapshotNumber(value) {
  return Math.round(value * 1_000_000) / 1_000_000
}

// 中文注释：是什么：boundedPositiveWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 boundedPositiveWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function boundedPositiveWeight(value) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight <= 0) return 0
  return Math.min(weight, MAX_RANDOM_WEIGHT)
}
