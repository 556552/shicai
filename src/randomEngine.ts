import {
  positiveFiniteWeight,
  createSeededRandom,
  createWeightedSampler,
  randomFloat,
  randomIntegerBelow,
  type RandomSource,
  type WeightedValue,
  weightedSampleWithoutRepeat,
} from './random'
import { normalizeRandomQuotaRules } from '../shared/randomQuotaRules.mjs'
import { selectRandomQuotas, RANDOM_QUOTA_MAX_EDGES } from '../shared/randomQuotaSelection.mjs'
import { customFieldValueMatches, normalizeCustomFieldFilters, type CustomFieldFilter, type CustomFieldValue } from './customFields'

export const RANDOM_ENGINE_VERSION = 'weighted-v7'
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
  /** 各配额占用独立名额，条件与基础筛选同时满足。 */
  quotas?: Array<{ count: number; filters?: RandomCandidateFilters }>
  excludePrevious?: boolean
  excludeScope?: RandomExcludeScope
  fairness?: RandomFairnessRule
  engine?: RandomEngineMode
}

export type RandomCandidateFilters = {
  tags?: string[]
  itemTypes?: string[]
  groupIds?: number[]
  /** undefined/null uses the full pool; an explicit empty array selects no materials. */
  itemIds?: number[] | null
  tagMatch?: RandomFilterMatchMode
  customFields?: CustomFieldFilter[]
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
  customFields?: Record<string, CustomFieldValue>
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
  quotas?: Array<{ count: number; filters?: RandomCandidateFilters }>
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

export type PreparedRandomSampler<T> = {
  diagnostics: RandomSelectionDiagnostics
  poolSnapshot: RandomPoolSnapshot
  selectionPoolSnapshot: RandomPoolSnapshot
  sample: (seed?: string) => RandomSelection<T>[]
  /** 固定池的单抽概率，完整窄行仅在诊断调用时展开，不受历史快照截断影响。 */
  inspectDistribution: () => Array<{ id: number | string; value: string; expectedRate: number }>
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
  quotas: Array<{ count: number; filters: Required<RandomCandidateFilters> }>
  excludePrevious: boolean
  excludeScope: RandomExcludeScope
  fairness: Required<RandomFairnessRule>
  engine: RandomEngineMode
}

export function normalizeRandomWeight(value: unknown) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

export function seededShuffle<T>(items: T[], seed: string) {
  return shuffleWithRandom(items, createSeededRandom(seed))
}

export function shuffleWithRandom<T>(items: T[], random: RandomSource = randomFloat) {
  const next = Array.isArray(items) ? [...items] : []
  for (let index = next.length - 1; index > 0; index -= 1) {
    const target = randomIntegerBelow(index + 1, random)
    const item = next[index]
    next[index] = next[target]
    next[target] = item
  }
  return next
}

// 界面校验只需数量，避免为每次输入构造历史快照和候选指纹。
export function inspectRandomSelectionCounts<T>(rule: RandomSelectionRule, candidates: RandomCandidate<T>[], previous: RandomPreviousState) {
  return prepareRandomPool(rule, candidates, previous).diagnostics
}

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

export function prepareRandomSampler<T>(
  rule: RandomSelectionRule = DEFAULT_RANDOM_RULE,
  candidates: RandomCandidate<T>[] = [],
  previous: RandomPreviousState = {},
  snapshotLimit = 200,
): PreparedRandomSampler<T> {
  const normalizedRule = normalizeRule(rule)
  const prepared = prepareRandomPool(normalizedRule, candidates, previous)
  const pool = normalizedRule.allowRepeat ? prepared.pool : prepared.uniquePool
  if (!prepared.pool.length) throw new Error('没有可随机抽取的素材')
  if (!pool.length) throw new Error('当前随机策略没有可用素材')
  if (!normalizedRule.allowRepeat && normalizedRule.count > pool.length) {
    throw new Error(`不重复模式最多生成 ${pool.length} 条`)
  }
  const quotaPools = prepareRandomQuotaPools(normalizedRule, candidates, previous)
  // 固定池重复抽取与单抽复用权重树，模拟万轮也无需反复解析全部 IEEE 权重。
  const reusableSampler = !quotaPools.length && (normalizedRule.allowRepeat || normalizedRule.count === 1)
    ? createWeightedSampler(pool) : null
  // 模拟和批量评估复用规范化、过滤、排序后的池，每轮只创建 RNG 并执行采样。
  return {
    diagnostics: prepared.diagnostics,
    poolSnapshot: snapshotPool(prepared.pool, snapshotLimit),
    selectionPoolSnapshot: snapshotPool(pool, snapshotLimit),
    inspectDistribution() {
      if (normalizedRule.count !== 1 || quotaPools.length) throw new Error('概率诊断仅适用于无配额的固定池单抽')
      const totalWeight = pool.reduce((sum, item) => sum + positiveFiniteWeight(item.weight), 0)
      return pool.map(item => ({ id: item.id, value: item.value,
        expectedRate: totalWeight > 0 ? positiveFiniteWeight(item.weight) / totalWeight : 0 }))
    },
    sample(seed = normalizedRule.seed) {
      const random = seed ? createSeededRandom(seed) : randomFloat
      if (reusableSampler) return Array.from({ length: normalizedRule.count }, () => reusableSampler.pick(random))
      return quotaPools.length
        ? selectRandomQuotas({ quotas: quotaPools, candidates: pool, count: normalizedRule.count, allowRepeat: normalizedRule.allowRepeat,
          sample: (items, quantity, repeat) => repeat ? pickWithRepeat(items, quantity, random) : weightedSampleWithoutRepeat(items, quantity, random) }).selections
        : normalizedRule.allowRepeat ? pickWithRepeat(pool, normalizedRule.count, random) : weightedSampleWithoutRepeat(pool, normalizedRule.count, random)
    },
  }
}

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
  const quotaPools = prepareRandomQuotaPools(normalizedRule, candidates, previous)
  const selections = quotaPools.length
    ? selectRandomQuotas({ quotas: quotaPools, candidates: pool, count, allowRepeat: normalizedRule.allowRepeat,
      sample: (items, quantity, repeat) => repeat ? pickWithRepeat(items, quantity, random) : weightedSampleWithoutRepeat(items, quantity, random) }).selections
    : normalizedRule.allowRepeat ? pickWithRepeat(pool, count, random) : weightedSampleWithoutRepeat(pool, count, random)
  const diagnostics = prepared.diagnostics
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
    ...(normalizedRule.quotas.length ? { quotas: normalizedRule.quotas.map(quota => ({ count: quota.count, filters: compactCandidateFilters(quota.filters) })) } : {}),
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
    values: selections.map((selection) => selection.value),
    itemIds: selections.map((selection) => selection.id),
    meta,
    diagnostics,
  }
}

function prepareRandomQuotaPools<T>(rule: NormalizedRandomSelectionRule, candidates: RandomCandidate<T>[], previous: RandomPreviousState) {
  if (!rule.quotas.length) return []
  const source = Array.isArray(candidates) ? candidates : []
  // 两层筛选分别检查，保留基础 any/all 语义，配额不能扩大用户指定范围。
  const eligible = source.filter(candidate => isRecord(candidate) && candidateMatchesFilters(candidate, rule.filters))
  if (eligible.length * rule.quotas.length > RANDOM_QUOTA_MAX_EDGES) throw new Error('配额组合超过计算预算，请减少配额或缩小候选范围')
  return rule.quotas.map(quota => {
    const prepared = prepareRandomPool({ ...rule, filters: quota.filters, quotas: [] }, eligible, previous)
    return { count: quota.count, candidates: rule.allowRepeat ? prepared.pool : prepared.uniquePool }
  })
}

function normalizeRule(rule: RandomSelectionRule = DEFAULT_RANDOM_RULE): NormalizedRandomSelectionRule {
  const safeRule = isRecord(rule) ? rule : DEFAULT_RANDOM_RULE
  const fairness = normalizeFairness(safeRule.fairness)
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
    quotas: normalizeRandomQuotaRules(safeRule.quotas, normalizeSelectionCount(safeRule.count), value => normalizeCandidateFilters(value as RandomCandidateFilters)),
    excludePrevious: Boolean(safeRule.excludePrevious),
    excludeScope,
    fairness,
    engine: safeRule.engine === 'server' ? 'server' : 'client',
  }
}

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
    .map((candidate, order) => ({ candidate, order }))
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
    .map(({ candidate, order }) => {
      const value = candidateText(candidate.value)
      const baseWeight = baseCandidateWeight(candidate, normalizedRule, groupTotals)
      const groupRatio = groupRatioFor(normalizedRule, candidate.groupId)
      const uniqueKey = candidateText(candidate.uniqueKey).trim() ||
        `${candidateText(candidate.groupId) || 'none'}:id:${candidateText(candidate.id)}`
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
    .sort((left, right) => stableCandidateSort(left, right))
    .map(stripGroupRatio)

  normalizeGroupRatioWeights(pool, normalizedRule)
  const uniquePool = aggregateUniqueCandidates(pool)
  // 跨库同唯一键沿用代表项所属库；聚合后的实际抽样池也需要保持该库的配置比例。
  if (!normalizedRule.allowRepeat) normalizeGroupRatioWeights(uniquePool, normalizedRule)
  diagnostics.effectiveCandidateCount = pool.length
  diagnostics.uniqueCandidateCount = uniquePool.length
  return { pool, uniquePool, diagnostics }
}

function normalizeGroupRatioWeights<T>(pool: PreparedCandidate<T>[], rule: NormalizedRandomSelectionRule) {
  if (rule.weightMode !== 'groupRatio') return
  const totals = new Map<number | null, number>()
  for (const candidate of pool) {
    totals.set(candidate.groupId, (totals.get(candidate.groupId) ?? 0) + candidate.weight)
  }
  // 排除和公平策略只调整库内相对概率，最终各可选库的总有效权重仍等于配置比例。
  for (const candidate of pool) {
    const scale = groupRatioFor(rule, candidate.groupId) / (totals.get(candidate.groupId) ?? 1)
    candidate.baseWeight *= scale
    candidate.weight *= scale
    candidate.effectiveWeight = candidate.weight
  }
}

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

function pickWithRepeat<T>(pool: PreparedCandidate<T>[], count: number, random: RandomSource) {
  const sampler = createWeightedSampler(pool, random)
  return Array.from({ length: count }, () => sampler.pick())
}

function stableCandidateSort<T>(left: PreparedCandidate<T>, right: PreparedCandidate<T>) {
  return (
    (safeNumber(left.groupId) ?? 0) - (safeNumber(right.groupId) ?? 0) ||
    compareCodePoints(left.uniqueKey, right.uniqueKey) ||
    compareCodePoints(candidateText(left.id), candidateText(right.id)) ||
    left.order - right.order
  )
}

function compareCodePoints(left: string, right: string) {
  let leftIndex = 0
  let rightIndex = 0
  while (leftIndex < left.length && rightIndex < right.length) {
    const leftPoint = left.codePointAt(leftIndex) ?? 0
    const rightPoint = right.codePointAt(rightIndex) ?? 0
    if (leftPoint !== rightPoint) return leftPoint - rightPoint
    leftIndex += leftPoint > 0xffff ? 2 : 1
    rightIndex += rightPoint > 0xffff ? 2 : 1
  }
  return (left.length - leftIndex) - (right.length - rightIndex)
}

function fingerprintPool<T>(pool: PreparedCandidate<T>[]) {
  let hash = 0x811c9dc5
  for (const item of pool) {
    // 数组编码保留字段边界和权重精度，避免分隔符或微小配比改变被指纹抹平。
    const token = JSON.stringify([item.id, item.groupId, item.uniqueKey, item.weight])
    for (let index = 0; index < token.length; index += 1) {
      hash ^= token.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193)
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function snapshotPool<T>(pool: PreparedCandidate<T>[], limit = 200): RandomPoolSnapshot {
  const snapshotLimit = normalizeSnapshotLimit(limit)
  const items = pool.slice(0, snapshotLimit).map((item) => ({
    id: item.id,
    groupId: item.groupId,
    uniqueKey: item.uniqueKey,
    baseWeight: roundSnapshotNumber(item.baseWeight),
    // 快照和抽样共用有效权重，不能再次封顶丢失保底或内容合并后的概率。
    effectiveWeight: positiveFiniteWeight(item.weight),
    fairnessMultiplier: roundSnapshotNumber(item.fairnessMultiplier),
  }))
  return {
    sampleSize: items.length,
    truncatedCount: Math.max(0, pool.length - items.length),
    totalEffectiveWeight: pool.reduce((sum, item) => sum + positiveFiniteWeight(item.weight), 0),
    items,
  }
}

function toStringSet(values: unknown) {
  if (Array.isArray(values) || values instanceof Set) {
    return new Set([...values].map(candidateText))
  }
  return new Set<string>()
}

function candidateText(value: unknown) {
  if (typeof value === 'object' || typeof value === 'function') return ''
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- 结构化对象已在上方排除。
  return value == null ? '' : String(value)
}

function normalizeGroupRatios(value: unknown) {
  if (!isRecord(value)) return undefined
  const ratios: Record<number, number> = {}
  Object.entries(value).forEach(([key, ratio]) => {
    const groupId = Number(key)
    if (Number.isFinite(groupId)) ratios[groupId] = normalizeRandomWeight(ratio)
  })
  return Object.keys(ratios).length ? ratios : undefined
}

function normalizeCandidateFilters(value: unknown): Required<RandomCandidateFilters> {
  const source = isRecord(value) ? value : {}
  return {
    tags: normalizeFilterTexts(source.tags),
    itemTypes: normalizeFilterTexts(source.itemTypes),
    groupIds: normalizeFilterGroupIds(source.groupIds),
    itemIds: source.itemIds == null ? null : normalizeFilterGroupIds(source.itemIds),
    tagMatch: source.tagMatch === 'all' ? 'all' : 'any',
    customFields: normalizeCustomFieldFilters(source.customFields),
  }
}

function normalizedFilterText(value: unknown) {
  return candidateText(value).trim().replace(/^#+/, '').toLowerCase()
}

function normalizeFilterTexts(value: unknown) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(normalizedFilterText).filter(Boolean))]
}

function collectNormalizedTags(target: Set<string>, value: unknown) {
  if (!Array.isArray(value)) return target
  for (const item of value) {
    const tag = normalizedFilterText(item)
    if (tag) target.add(tag)
  }
  return target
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
  if (filters.itemIds !== null) compact.itemIds = filters.itemIds
  if (filters.tags.length && filters.tagMatch === 'all') compact.tagMatch = 'all'
  if (filters.customFields.length) compact.customFields = filters.customFields
  return Object.keys(compact).length ? compact : undefined
}

// 中文注释：候选过滤是逐条调用的热路径（池上限由 MAX_RANDOM_POOL_SNAPSHOT 控制），
// groupIds/itemTypes 用数组 includes 会退化成「候选数 × 过滤项数」。按 filters 对象缓存一次性
// 构建的 Set：调用方无需改动，同一轮抽取里 prepareRandomPool 与 groupWeightTotals 两处也能共用。
const preparedFilterLookups = new WeakMap<Required<RandomCandidateFilters>, {
  groupIds: Set<number>
  itemIds: Set<number> | null
  itemTypes: Set<string>
}>()

function filterLookups(filters: Required<RandomCandidateFilters>) {
  const cached = preparedFilterLookups.get(filters)
  if (cached) return cached
  const prepared = {
    groupIds: new Set(filters.groupIds),
    itemIds: filters.itemIds === null ? null : new Set(filters.itemIds),
    itemTypes: new Set(filters.itemTypes),
  }
  preparedFilterLookups.set(filters, prepared)
  return prepared
}

function candidateMatchesFilters<T>(candidate: RandomCandidate<T>, filters: Required<RandomCandidateFilters>) {
  const lookups = filterLookups(filters)
  if (lookups.itemIds !== null && !lookups.itemIds.has(Number(candidate.id))) return false
  if (filters.groupIds.length && !lookups.groupIds.has(normalizedGroupId(candidate.groupId) ?? 0)) return false
  const itemType = candidateText(candidate.itemType || recordValue(candidate.item, 'itemType')).trim().toLowerCase()
  if (filters.itemTypes.length && !lookups.itemTypes.has(itemType)) return false
  if (filters.customFields.length && !filters.customFields.every((filter) => customFieldValueMatches(candidate.customFields?.[filter.fieldId] ?? null, filter))) return false
  if (!filters.tags.length) return true

  // 直接往同一个 Set 里收集，避免每条候选都产生「两个中间 Set + 三个中间数组」的临时分配。
  const candidateTags = collectNormalizedTags(
    collectNormalizedTags(new Set<string>(), candidate.tags),
    recordValue(candidate.item, 'tags'),
  )
  if (!candidateTags.size) return false
  return filters.tagMatch === 'all'
    ? filters.tags.every((tag) => candidateTags.has(tag))
    : filters.tags.some((tag) => candidateTags.has(tag))
}

function recordValue<T>(record: unknown, key: string): T | undefined {
  if (!isRecord(record)) return undefined
  return record[key] as T | undefined
}

function groupRatioFor(rule: NormalizedRandomSelectionRule, groupId: unknown) {
  const key = safeNumber(groupId)
  return normalizeRandomWeight(key === undefined ? 1 : rule.groupRatios?.[key] ?? 1)
}

function normalizedGroupId(groupId: unknown) {
  return safeNumber(groupId) ?? null
}

function normalizedCandidateId(id: unknown): number | string {
  if (typeof id === 'string') return id
  if (typeof id === 'number' && Number.isFinite(id)) return id
  return candidateText(id)
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
  } catch {
    return undefined
  }
}

function normalizeSelectionCount(value: unknown) {
  const count = Math.floor(safeNumber(value) ?? 1)
  if (!Number.isFinite(count)) return 1
  return Math.min(MAX_RANDOM_SELECTION_COUNT, Math.max(1, count))
}

function normalizeSnapshotLimit(value: unknown) {
  const count = Math.floor(safeNumber(value) ?? 200)
  if (!Number.isFinite(count)) return 200
  return Math.min(MAX_RANDOM_POOL_SNAPSHOT, Math.max(0, count))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function roundSnapshotNumber(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000
}
