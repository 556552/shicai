import {
  createSeededRandom,
  createWeightedSampler,
  randomFloat,
  type RandomSource,
  type WeightedValue,
  weightedSampleWithoutRepeat,
} from './random'

export const RANDOM_ENGINE_VERSION = 'weighted-v3'

export type RandomWeightMode = 'item' | 'groupRatio' | 'equal'
export type RandomExcludeScope = 'itemId' | 'uniqueKey' | 'both'
export type RandomFairnessMode = 'off' | 'cooldown' | 'decay' | 'pity' | 'balanced'
export type RandomEngineMode = 'client' | 'server'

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
  excludePrevious?: boolean
  excludeScope?: RandomExcludeScope
  fairness?: RandomFairnessRule
  engine?: RandomEngineMode
}

export type RandomCandidate<T> = {
  id: number | string
  groupId?: number | null
  value: string
  weight?: number
  enabled?: boolean
  uniqueKey?: string | null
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
  mixedMode: boolean
  candidateCount: number
  uniqueCandidateCount: number
  sourceGroupCount: number
  seed?: string
  excludePreviousResult?: boolean
  poolHash: string
  poolSnapshot: RandomPoolSnapshot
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

type PreparedCandidate<T> = RandomSelection<T> & {
  order: number
}

type NormalizedRandomSelectionRule = {
  count: number
  allowRepeat: boolean
  seed?: string
  weightMode: RandomWeightMode
  groupRatios?: Record<number, number>
  excludePrevious: boolean
  excludeScope: RandomExcludeScope
  fairness: Required<RandomFairnessRule>
  engine: RandomEngineMode
}

export function normalizeRandomWeight(value: unknown) {
  const weight = Number(value)
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(weight * 1000) / 1000
}

export function seededShuffle<T>(items: T[], seed: string) {
  return shuffleWithRandom(items, createSeededRandom(seed))
}

export function shuffleWithRandom<T>(items: T[], random: RandomSource = randomFloat) {
  const next = [...items]
  for (let index = next.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1))
    const item = next[index]
    next[index] = next[target]
    next[target] = item
  }
  return next
}

export function inspectRandomSelectionPool<T>(
  rule: RandomSelectionRule,
  candidates: RandomCandidate<T>[],
  previous: RandomPreviousState = {},
  snapshotLimit = 200,
) {
  const prepared = prepareRandomPool(rule, candidates, previous)
  return {
    diagnostics: prepared.diagnostics,
    candidateCount: prepared.pool.length,
    uniqueCandidateCount: prepared.uniquePool.length,
    poolHash: fingerprintPool(prepared.pool),
    poolSnapshot: snapshotPool(prepared.pool, snapshotLimit),
  }
}

export function generateRandomSelection<T>(
  rule: RandomSelectionRule,
  candidates: RandomCandidate<T>[],
  previous: RandomPreviousState = {},
): RandomSelectionResult<T> {
  const normalizedRule = normalizeRule(rule)
  const prepared = prepareRandomPool(normalizedRule, candidates, previous)
  const count = Math.max(1, Math.floor(normalizedRule.count || 1))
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
    mixedMode: normalizedRule.weightMode === 'groupRatio',
    candidateCount: prepared.pool.length,
    uniqueCandidateCount: prepared.uniquePool.length,
    sourceGroupCount: sourceGroups.size || 1,
    seed: normalizedRule.seed || undefined,
    excludePreviousResult: normalizedRule.excludePrevious || undefined,
    poolHash: fingerprintPool(prepared.pool),
    poolSnapshot: snapshotPool(prepared.pool),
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

function normalizeRule(rule: RandomSelectionRule): NormalizedRandomSelectionRule {
  const fairness = normalizeFairness(rule.fairness)
  const weightMode: RandomWeightMode = RANDOM_WEIGHT_MODES.has(rule.weightMode as RandomWeightMode)
    ? rule.weightMode as RandomWeightMode
    : 'item'
  const excludeScope: RandomExcludeScope = RANDOM_EXCLUDE_SCOPES.has(rule.excludeScope as RandomExcludeScope)
    ? rule.excludeScope as RandomExcludeScope
    : 'itemId'
  return {
    count: Math.max(1, Math.floor(Number(rule.count) || 1)),
    allowRepeat: Boolean(rule.allowRepeat),
    seed: rule.seed?.trim() || undefined,
    weightMode,
    groupRatios: rule.groupRatios,
    excludePrevious: Boolean(rule.excludePrevious),
    excludeScope,
    fairness,
    engine: rule.engine === 'server' ? 'server' : 'client',
  }
}

function normalizeFairness(fairness?: RandomFairnessRule): Required<RandomFairnessRule> {
  const mode = RANDOM_FAIRNESS_MODES.has(fairness?.mode as RandomFairnessMode) ? fairness?.mode ?? 'off' : 'off'
  return {
    enabled: Boolean(fairness?.enabled && mode !== 'off'),
    mode,
    cooldownRounds: Math.max(0, Math.floor(Number(fairness?.cooldownRounds ?? 1) || 0)),
    recentPenalty: clamp(Number(fairness?.recentPenalty ?? 0.5), 0, 0.95),
    longMissedBoost: clamp(Number(fairness?.longMissedBoost ?? 0.2), 0, 10),
    maxBoost: Math.max(1, Number(fairness?.maxBoost ?? 3) || 3),
    pityAfterMisses: Math.max(1, Math.floor(Number(fairness?.pityAfterMisses ?? 8) || 8)),
  }
}

function prepareRandomPool<T>(
  rule: RandomSelectionRule,
  candidates: RandomCandidate<T>[],
  previous: RandomPreviousState,
) {
  const normalizedRule = normalizeRule(rule)
  const previousItemIds = toStringSet(previous.selectedItemIds)
  const previousUniqueKeys = toStringSet(previous.selectedUniqueKeys)
  const groupTotals = groupWeightTotals(candidates, normalizedRule)
  const diagnostics: RandomSelectionDiagnostics = {
    inputCount: candidates.length,
    disabledCount: 0,
    emptyValueCount: 0,
    zeroWeightCount: 0,
    groupRatioExcludedCount: 0,
    previousExcludedCount: 0,
    fairnessExcludedCount: 0,
    effectiveCandidateCount: 0,
    uniqueCandidateCount: 0,
  }

  const pool = candidates
    .map((candidate, order) => ({ candidate, order }))
    .filter(({ candidate }) => {
      if (candidate.enabled === false) {
        diagnostics.disabledCount += 1
        return false
      }
      if (!candidateText(candidate.value).trim()) {
        diagnostics.emptyValueCount += 1
        return false
      }
      return true
    })
    .map(({ candidate, order }) => {
      const value = candidateText(candidate.value)
      const baseWeight = baseCandidateWeight(candidate, normalizedRule, groupTotals)
      const groupRatio = normalizeRandomWeight(normalizedRule.groupRatios?.[Number(candidate.groupId)] ?? 1)
      const uniqueKey = candidateText(candidate.uniqueKey).trim() || `${candidate.groupId ?? 'none'}:${value}`
      const fairnessMultiplier = fairnessMultiplierFor(
        candidate,
        uniqueKey,
        normalizedRule.fairness,
        previous,
        previousItemIds,
        previousUniqueKeys,
      )
      const effectiveWeight = normalizedRule.weightMode === 'equal'
        ? fairnessMultiplier
        : baseWeight * fairnessMultiplier

      return {
        id: candidate.id,
        groupId: candidate.groupId ?? null,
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

  const uniquePool = aggregateUniqueCandidates(pool)
  diagnostics.effectiveCandidateCount = pool.length
  diagnostics.uniqueCandidateCount = uniquePool.length
  return { pool, uniquePool, diagnostics }
}

function groupWeightTotals<T>(candidates: RandomCandidate<T>[], rule: NormalizedRandomSelectionRule) {
  const totals = new Map<number | null, number>()
  if (rule.weightMode !== 'groupRatio') return totals

  for (const candidate of candidates) {
    if (candidate.enabled === false || !candidateText(candidate.value).trim()) continue
    const groupRatio = normalizeRandomWeight(rule.groupRatios?.[Number(candidate.groupId)] ?? 1)
    const weight = normalizeRandomWeight(candidate.weight ?? 1)
    if (groupRatio <= 0 || weight <= 0) continue
    const groupId = candidate.groupId ?? null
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

  const groupRatio = normalizeRandomWeight(rule.groupRatios?.[Number(candidate.groupId)] ?? 1)
  const groupTotal = groupTotals.get(candidate.groupId ?? null) ?? 0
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
  const stats = previous.statsByItemId?.[String(candidate.id)] ?? previous.statsByUniqueKey?.[uniqueKey]
  const recent = previousItemIds.has(String(candidate.id)) ||
    previousUniqueKeys.has(uniqueKey) ||
    Number(stats?.lastHitRound ?? Infinity) < fairness.cooldownRounds
  let multiplier = 1

  if ((fairness.mode === 'cooldown' || fairness.mode === 'balanced') && recent) return 0
  if ((fairness.mode === 'decay' || fairness.mode === 'balanced') && recent) {
    multiplier *= 1 - fairness.recentPenalty
  }
  if (fairness.mode === 'pity' || fairness.mode === 'balanced') {
    const missRounds = Math.max(0, Number(stats?.missRounds ?? 0))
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
  if (rule.excludeScope === 'itemId') return previousItemIds.has(String(candidate.id))
  if (rule.excludeScope === 'uniqueKey') return previousUniqueKeys.has(candidate.uniqueKey)
  return previousItemIds.has(String(candidate.id)) || previousUniqueKeys.has(candidate.uniqueKey)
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
    Number(left.groupId ?? 0) - Number(right.groupId ?? 0) ||
    left.uniqueKey.localeCompare(right.uniqueKey) ||
    String(left.id).localeCompare(String(right.id)) ||
    left.order - right.order
  )
}

function fingerprintPool<T>(pool: PreparedCandidate<T>[]) {
  let hash = 0x811c9dc5
  for (const item of pool) {
    const token = `${item.id}|${item.groupId ?? ''}|${item.uniqueKey}|${item.weight.toFixed(8)};`
    for (let index = 0; index < token.length; index += 1) {
      hash ^= token.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193)
    }
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function snapshotPool<T>(pool: PreparedCandidate<T>[], limit = 200): RandomPoolSnapshot {
  const items = pool.slice(0, limit).map((item) => ({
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
    totalEffectiveWeight: roundSnapshotNumber(pool.reduce((sum, item) => sum + item.effectiveWeight, 0)),
    items,
  }
}

function toStringSet(values: Array<number | string> | Set<number | string> | string[] | Set<string> | undefined) {
  return new Set([...(values ?? [])].map((value) => String(value)))
}

function candidateText(value: unknown) {
  return `${value ?? ''}`
}

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function roundSnapshotNumber(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000
}
