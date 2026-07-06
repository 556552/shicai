import {
  createSeededRandom,
  createWeightedSampler,
  randomFloat,
  safeRandomUnit,
  type RandomSource,
  type WeightedValue,
  weightedSampleWithoutRepeat,
} from './random'

export const RANDOM_ENGINE_VERSION = 'weighted-v3'
const MAX_RANDOM_SELECTION_COUNT = 10_000
const MAX_RANDOM_WEIGHT = 1_000_000
const MAX_RANDOM_POOL_SNAPSHOT = 10_000

export type RandomWeightMode = 'item' | 'groupRatio' | 'equal'
export type RandomExcludeScope = 'itemId' | 'uniqueKey' | 'both'
export type RandomFairnessMode = 'off' | 'cooldown' | 'decay' | 'pity' | 'balanced'
export type RandomEngineMode = 'client' | 'server'
export type RandomFilterMatchMode = 'all' | 'any'

export type RandomFairnessRule = {
  enabled?: boolean
  mode?: RandomFairnessMode
  cooldownRounds?: number
  recentPenalty?: number
  longMissedBoost?: number
  maxBoost?: number
  pityAfterMisses?: number
}

export type RandomSelectionRule = {
  count: number
  allowRepeat: boolean
  seed?: string
  weightMode?: RandomWeightMode
  groupRatios?: Record<number, number>
  filters?: RandomCandidateFilters
  excludePrevious?: boolean
  excludeScope?: RandomExcludeScope
  fairness?: RandomFairnessRule
  engine?: RandomEngineMode
}

export type RandomCandidateFilters = {
  tags?: string[]
  itemTypes?: string[]
  groupIds?: number[]
  tagMatch?: RandomFilterMatchMode
}

export type RandomCandidate<T> = {
  id: number | string
  groupId?: number | null
  value: string
  weight?: number
  enabled?: boolean
  uniqueKey?: string | null
  tags?: string[]
  itemType?: string | null
  item: T
}

export type RandomItemStats = {
  hitCount?: number
  missRounds?: number
  lastHitRound?: number
  lastHitAt?: string
}

export type RandomPreviousState = {
  selectedItemIds?: Array<number | string> | Set<number | string>
  selectedUniqueKeys?: string[] | Set<string>
  statsByItemId?: Record<string, RandomItemStats>
  statsByUniqueKey?: Record<string, RandomItemStats>
}

export type RandomSelection<T> = WeightedValue & {
  id: number | string
  groupId: number | null
  uniqueKey: string
  item: T
  baseWeight: number
  effectiveWeight: number
  fairnessMultiplier: number
}

export type RandomSelectionDiagnostics = {
  inputCount: number
  disabledCount: number
  emptyValueCount: number
  filterExcludedCount: number
  zeroWeightCount: number
  groupRatioExcludedCount: number
  previousExcludedCount: number
  fairnessExcludedCount: number
  effectiveCandidateCount: number
  uniqueCandidateCount: number
}

export type RandomPoolSnapshotItem = {
  id: number | string
  groupId: number | null
  uniqueKey: string
  baseWeight: number
  effectiveWeight: number
  fairnessMultiplier: number
}

export type RandomPoolSnapshot = {
  sampleSize: number
  truncatedCount: number
  totalEffectiveWeight: number
  items: RandomPoolSnapshotItem[]
}

export type RandomSelectionMeta = {
  algorithm: string
  generatedAt: string
  engine: RandomEngineMode
  rng: 'crypto' | 'seeded'
  allowRepeat: boolean
  weightMode: RandomWeightMode
  fairnessMode: RandomFairnessMode
  excludeScope: RandomExcludeScope
  filters?: RandomCandidateFilters
  mixedMode: boolean
  candidateCount: number
  uniqueCandidateCount: number
  sourceGroupCount: number
  seed?: string
  excludePreviousResult?: boolean
  poolHash: string
  poolSnapshot: RandomPoolSnapshot
  selectionPoolSnapshot: RandomPoolSnapshot
  diagnostics: RandomSelectionDiagnostics
}

export type RandomSelectionResult<T> = {
  selections: RandomSelection<T>[]
  values: string[]
  itemIds: Array<number | string>
  meta: RandomSelectionMeta
  diagnostics: RandomSelectionDiagnostics
}

const RANDOM_WEIGHT_MODES = new Set<RandomWeightMode>(['item', 'groupRatio', 'equal'])
const RANDOM_EXCLUDE_SCOPES = new Set<RandomExcludeScope>(['itemId', 'uniqueKey', 'both'])
const RANDOM_FAIRNESS_MODES = new Set<RandomFairnessMode>(['off', 'cooldown', 'decay', 'pity', 'balanced'])
const DEFAULT_RANDOM_RULE: RandomSelectionRule = { count: 1, allowRepeat: false }

type PreparedCandidate<T> = RandomSelection<T> & {
  order: number
}

type NormalizedRandomSelectionRule = {
  count: number
  allowRepeat: boolean
  seed?: string
  weightMode: RandomWeightMode
  groupRatios?: Record<number, number>
  filters: Required<RandomCandidateFilters>
  excludePrevious: boolean
  excludeScope: RandomExcludeScope
  fairness: Required<RandomFairnessRule>
  engine: RandomEngineMode
}

// 中文注释：是什么：normalizeRandomWeight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRandomWeight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeRandomWeight(value: unknown) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

// 中文注释：是什么：seededShuffle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 seededShuffle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function seededShuffle<T>(items: T[], seed: string) {
  return shuffleWithRandom(items, createSeededRandom(seed))
}

// 中文注释：是什么：shuffleWithRandom 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shuffleWithRandom 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function shuffleWithRandom<T>(items: T[], random: RandomSource = randomFloat) {
  const next = Array.isArray(items) ? [...items] : []
  for (let index = next.length - 1; index > 0; index -= 1) {
    const target = Math.floor(safeRandomUnit(random) * (index + 1))
    const item = next[index]
    next[index] = next[target]
    next[target] = item
  }
  return next
}

// 中文注释：是什么：inspectRandomSelectionPool 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 inspectRandomSelectionPool 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function inspectRandomSelectionPool<T>(
  rule: RandomSelectionRule = DEFAULT_RANDOM_RULE,
  candidates: RandomCandidate<T>[] = [],
  previous: RandomPreviousState = {},
  snapshotLimit = 200,
) {
  const normalizedRule = normalizeRule(rule)
  const prepared = prepareRandomPool(normalizedRule, candidates, previous)
  const selectionPool = normalizedRule.allowRepeat ? prepared.pool : prepared.uniquePool
  return {
    diagnostics: prepared.diagnostics,
    candidateCount: prepared.pool.length,
    uniqueCandidateCount: prepared.uniquePool.length,
    poolHash: fingerprintPool(prepared.pool),
    poolSnapshot: snapshotPool(prepared.pool, snapshotLimit),
    selectionPoolSnapshot: snapshotPool(selectionPool, snapshotLimit),
  }
}

// 中文注释：是什么：generateRandomSelection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generateRandomSelection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function generateRandomSelection<T>(
  rule: RandomSelectionRule = DEFAULT_RANDOM_RULE,
  candidates: RandomCandidate<T>[] = [],
  previous: RandomPreviousState = {},
): RandomSelectionResult<T> {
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
  const diagnostics = prepared.diagnostics
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const sourceGroups = new Set(prepared.pool.map((item) => item.groupId).filter((id) => id !== null))
  const meta: RandomSelectionMeta = {
    algorithm: RANDOM_ENGINE_VERSION,
    generatedAt: new Date().toISOString(),
    engine: normalizedRule.engine ?? 'client',
    rng: normalizedRule.seed ? 'seeded' : 'crypto',
    allowRepeat: normalizedRule.allowRepeat,
    weightMode: normalizedRule.weightMode,
    fairnessMode: normalizedRule.fairness?.enabled ? normalizedRule.fairness.mode : 'off',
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
    diagnostics,
  }

  return {
    selections,
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    values: selections.map((selection) => selection.value),
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    itemIds: selections.map((selection) => selection.id),
    meta,
    diagnostics,
  }
}

// 中文注释：是什么：normalizeRule 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRule 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRule(rule: RandomSelectionRule = DEFAULT_RANDOM_RULE): NormalizedRandomSelectionRule {
  const safeRule = isRecord(rule) ? rule : DEFAULT_RANDOM_RULE
  const fairness = normalizeFairness(safeRule.fairness as RandomFairnessRule)
  const weightMode: RandomWeightMode = RANDOM_WEIGHT_MODES.has(safeRule.weightMode as RandomWeightMode)
    ? safeRule.weightMode as RandomWeightMode
    : 'item'
  const excludeScope: RandomExcludeScope = RANDOM_EXCLUDE_SCOPES.has(safeRule.excludeScope as RandomExcludeScope)
    ? safeRule.excludeScope as RandomExcludeScope
    : 'itemId'
  return {
    count: normalizeSelectionCount(safeRule.count),
    allowRepeat: Boolean(safeRule.allowRepeat),
    seed: candidateText(safeRule.seed).trim() || undefined,
    weightMode,
    groupRatios: normalizeGroupRatios(safeRule.groupRatios),
    filters: normalizeCandidateFilters(safeRule.filters),
    excludePrevious: Boolean(safeRule.excludePrevious),
    excludeScope,
    fairness,
    engine: safeRule.engine === 'server' ? 'server' : 'client',
  }
}

// 中文注释：是什么：normalizeFairness 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFairness 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFairness(fairness?: RandomFairnessRule): Required<RandomFairnessRule> {
  const safeFairness = isRecord(fairness) ? fairness : {}
  const mode = RANDOM_FAIRNESS_MODES.has(safeFairness.mode as RandomFairnessMode)
    ? safeFairness.mode as RandomFairnessMode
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
function prepareRandomPool<T>(
  rule: RandomSelectionRule,
  candidates: RandomCandidate<T>[],
  previous: RandomPreviousState,
) {
  const normalizedRule = normalizeRule(rule)
  const safeCandidates = Array.isArray(candidates) ? candidates : []
  const safePrevious: RandomPreviousState = isRecord(previous) ? previous : {}
  const previousItemIds = toStringSet(safePrevious.selectedItemIds)
  const previousUniqueKeys = toStringSet(safePrevious.selectedUniqueKeys)
  const groupTotals = groupWeightTotals(safeCandidates, normalizedRule)
  const diagnostics: RandomSelectionDiagnostics = {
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
      if (!candidateMatchesFilters(candidate, normalizedRule.filters)) {
        diagnostics.filterExcludedCount += 1
        return false
      }
      return true
    })
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map(({ candidate, order }) => {
      const value = candidateText(candidate.value)
      const baseWeight = baseCandidateWeight(candidate, normalizedRule, groupTotals)
      const groupRatio = groupRatioFor(normalizedRule, candidate.groupId)
      const uniqueKey = candidateText(candidate.uniqueKey).trim() || `${candidateText(candidate.groupId) || 'none'}:${value}`
      const fairnessMultiplier = fairnessMultiplierFor(
        candidate,
        uniqueKey,
        normalizedRule.fairness,
        safePrevious,
        previousItemIds,
        previousUniqueKeys,
      )
      const effectiveWeight = normalizedRule.weightMode === 'equal'
        ? fairnessMultiplier
        : baseWeight * fairnessMultiplier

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
      if (isPreviousExcluded(candidate, normalizedRule, previousItemIds, previousUniqueKeys)) {
        diagnostics.previousExcludedCount += 1
        return false
      }
      if (candidate.effectiveWeight <= 0) {
        diagnostics.fairnessExcludedCount += 1
        return false
      }
      return true
    })
    // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .sort((left, right) => stableCandidateSort(left, right))
    .map(stripGroupRatio)

  const uniquePool = aggregateUniqueCandidates(pool)
  diagnostics.effectiveCandidateCount = pool.length
  diagnostics.uniqueCandidateCount = uniquePool.length
  return { pool, uniquePool, diagnostics }
}

// 中文注释：是什么：groupWeightTotals 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 groupWeightTotals 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function groupWeightTotals<T>(candidates: RandomCandidate<T>[], rule: NormalizedRandomSelectionRule) {
  const totals = new Map<number | null, number>()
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
function baseCandidateWeight<T>(
  candidate: RandomCandidate<T>,
  rule: NormalizedRandomSelectionRule,
  groupTotals: Map<number | null, number>,
) {
  const weight = rule.weightMode === 'equal' ? 1 : normalizeRandomWeight(candidate.weight ?? 1)
  if (weight <= 0) return 0
  if (rule.weightMode !== 'groupRatio') return weight

  const groupRatio = groupRatioFor(rule, candidate.groupId)
  const groupTotal = groupTotals.get(normalizedGroupId(candidate.groupId)) ?? 0
  return groupTotal > 0 ? (weight / groupTotal) * groupRatio : 0
}

// 中文注释：是什么：fairnessMultiplierFor 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 fairnessMultiplierFor 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function fairnessMultiplierFor<T>(
  candidate: RandomCandidate<T>,
  uniqueKey: string,
  fairness: Required<RandomFairnessRule>,
  previous: RandomPreviousState,
  previousItemIds: Set<string>,
  previousUniqueKeys: Set<string>,
) {
  if (!fairness.enabled) return 1
  const itemId = candidateText(candidate.id)
  const stats =
    recordValue<RandomItemStats>(previous.statsByItemId, itemId) ??
    recordValue<RandomItemStats>(previous.statsByUniqueKey, uniqueKey)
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
function isPreviousExcluded<T>(
  candidate: PreparedCandidate<T>,
  rule: NormalizedRandomSelectionRule,
  previousItemIds: Set<string>,
  previousUniqueKeys: Set<string>,
) {
  if (!rule.excludePrevious) return false
  const itemId = candidateText(candidate.id)
  if (rule.excludeScope === 'itemId') return previousItemIds.has(itemId)
  if (rule.excludeScope === 'uniqueKey') return previousUniqueKeys.has(candidate.uniqueKey)
  return previousItemIds.has(itemId) || previousUniqueKeys.has(candidate.uniqueKey)
}

// 中文注释：是什么：aggregateUniqueCandidates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 aggregateUniqueCandidates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function aggregateUniqueCandidates<T>(pool: PreparedCandidate<T>[]) {
  const values = new Map<string, PreparedCandidate<T>>()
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

// 中文注释：是什么：stripGroupRatio 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stripGroupRatio 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function stripGroupRatio<T>(candidate: PreparedCandidate<T> & { groupRatio: number }) {
  return {
    id: candidate.id,
    groupId: candidate.groupId,
    value: candidate.value,
    weight: candidate.weight,
    uniqueKey: candidate.uniqueKey,
    item: candidate.item,
    baseWeight: candidate.baseWeight,
    effectiveWeight: candidate.effectiveWeight,
    fairnessMultiplier: candidate.fairnessMultiplier,
    order: candidate.order,
  }
}

// 中文注释：是什么：pickWithRepeat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pickWithRepeat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pickWithRepeat<T>(pool: PreparedCandidate<T>[], count: number, random: RandomSource) {
  const sampler = createWeightedSampler(pool, random)
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return Array.from({ length: count }, () => sampler.pick())
}

// 中文注释：是什么：stableCandidateSort 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stableCandidateSort 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function stableCandidateSort<T>(left: PreparedCandidate<T>, right: PreparedCandidate<T>) {
  return (
    (safeNumber(left.groupId) ?? 0) - (safeNumber(right.groupId) ?? 0) ||
    left.uniqueKey.localeCompare(right.uniqueKey) ||
    candidateText(left.id).localeCompare(candidateText(right.id)) ||
    left.order - right.order
  )
}

// 中文注释：是什么：fingerprintPool 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 fingerprintPool 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function fingerprintPool<T>(pool: PreparedCandidate<T>[]) {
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
function snapshotPool<T>(pool: PreparedCandidate<T>[], limit = 200): RandomPoolSnapshot {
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
function toStringSet(values: unknown) {
  if (Array.isArray(values) || values instanceof Set) {
    return new Set([...values].map(candidateText))
  }
  return new Set<string>()
}

// 中文注释：是什么：candidateText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 candidateText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function candidateText(value: unknown) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}

// 中文注释：是什么：normalizeGroupRatios 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeGroupRatios 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeGroupRatios(value: unknown) {
  if (!isRecord(value)) return undefined
  const ratios: Record<number, number> = {}
  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  Object.entries(value).forEach(([key, ratio]) => {
    const groupId = Number(key)
    if (Number.isFinite(groupId)) ratios[groupId] = normalizeRandomWeight(ratio)
  })
  return Object.keys(ratios).length ? ratios : undefined
}

// 中文注释：是什么：归一化随机池过滤条件；为什么：前端和后端会传入自由文本，需要在引擎层收敛格式；用处：标签、类型、素材库配额和池检查；目的：避免每个入口重复实现过滤兼容逻辑。
function normalizeCandidateFilters(value: unknown): Required<RandomCandidateFilters> {
  const source = isRecord(value) ? value : {}
  return {
    tags: normalizeFilterTexts(source.tags),
    itemTypes: normalizeFilterTexts(source.itemTypes),
    groupIds: normalizeFilterGroupIds(source.groupIds),
    tagMatch: source.tagMatch === 'all' ? 'all' : 'any',
  }
}

function normalizeFilterTexts(value: unknown) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((item) => candidateText(item).trim().replace(/^#+/, '').toLowerCase()).filter(Boolean))]
}

function normalizeFilterGroupIds(value: unknown) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(safeNumber).filter((id): id is number => typeof id === 'number' && Number.isFinite(id) && id > 0))]
}

function compactCandidateFilters(filters: Required<RandomCandidateFilters>): RandomCandidateFilters | undefined {
  const compact: RandomCandidateFilters = {}
  if (filters.tags.length) compact.tags = filters.tags
  if (filters.itemTypes.length) compact.itemTypes = filters.itemTypes
  if (filters.groupIds.length) compact.groupIds = filters.groupIds
  if (filters.tags.length && filters.tagMatch === 'all') compact.tagMatch = 'all'
  return Object.keys(compact).length ? compact : undefined
}

function candidateMatchesFilters<T>(candidate: RandomCandidate<T>, filters: Required<RandomCandidateFilters>) {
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
function recordValue<T>(record: unknown, key: string): T | undefined {
  if (!isRecord(record)) return undefined
  return record[key] as T | undefined
}

// 中文注释：是什么：groupRatioFor 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 groupRatioFor 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function groupRatioFor(rule: NormalizedRandomSelectionRule, groupId: unknown) {
  const key = safeNumber(groupId)
  return normalizeRandomWeight(key === undefined ? 1 : rule.groupRatios?.[key] ?? 1)
}

// 中文注释：是什么：normalizedGroupId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedGroupId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizedGroupId(groupId: unknown) {
  return safeNumber(groupId) ?? null
}

// 中文注释：是什么：normalizedCandidateId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedCandidateId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizedCandidateId(id: unknown): number | string {
  if (typeof id === 'string') return id
  if (typeof id === 'number' && Number.isFinite(id)) return id
  return candidateText(id)
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
  } catch {
    return undefined
  }
}

// 中文注释：是什么：normalizeSelectionCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSelectionCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSelectionCount(value: unknown) {
  const count = Math.floor(safeNumber(value) ?? 1)
  if (!Number.isFinite(count)) return 1
  return Math.min(MAX_RANDOM_SELECTION_COUNT, Math.max(1, count))
}

// 中文注释：是什么：normalizeSnapshotLimit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeSnapshotLimit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeSnapshotLimit(value: unknown) {
  const count = Math.floor(safeNumber(value) ?? 200)
  if (!Number.isFinite(count)) return 200
  return Math.min(MAX_RANDOM_POOL_SNAPSHOT, Math.max(0, count))
}

// 中文注释：是什么：isRecord 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isRecord 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// 中文注释：是什么：clamp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clamp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

// 中文注释：是什么：roundSnapshotNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 roundSnapshotNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function roundSnapshotNumber(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000
}
