import { randomFillSync } from 'node:crypto'
import { withRandomFormulas } from './runtime/random-candidate-formulas.mjs'
import { safeOptionalNumber as safeNumber } from './utils/numbers.mjs'
import { isPlainObject as isRecord } from './utils/validation.mjs'
import { normalizeRandomQuotaRules } from '../shared/randomQuotaRules.mjs'
import { selectRandomQuotas, RANDOM_QUOTA_MAX_EDGES } from '../shared/randomQuotaSelection.mjs'
import { customFieldValueMatches, normalizeCustomFieldFilters } from '../shared/customFields.mjs'
import { createSeededRandomV2 as seededRandom } from '../shared/seededRandomV2.mjs'
import { createExactWeightedPool, randomBigIntBelow } from '../shared/exactWeightedV1.mjs'

export const RANDOM_ENGINE_VERSION = 'weighted-v7'

const DEFAULT_RANDOM_RULE = { count: 1, allowRepeat: false }
const MAX_RANDOM_SELECTION_COUNT = 10_000
const MAX_RANDOM_WEIGHT = 1_000_000
const MAX_RANDOM_POOL_SNAPSHOT = 10_000
const RANDOM_BUFFER_SIZE = 1024
const randomBuffer = new Uint32Array(RANDOM_BUFFER_SIZE)
let randomBufferIndex = RANDOM_BUFFER_SIZE

export function generateRandomSelection(rule = DEFAULT_RANDOM_RULE, candidates = [], previous = {}, bundle, poolCache) {
  const normalizedRule = normalizeRule(rule)
  const count = normalizedRule.count
  // 公平、历史排除和配额每轮独立建池。固定池只在同一候选包内按规范化规则复用。
  const stable = poolCache && !normalizedRule.fairness.enabled && !normalizedRule.excludePrevious && !normalizedRule.quotas.length
  const key = stable && JSON.stringify([normalizedRule.allowRepeat, normalizedRule.weightMode, normalizedRule.groupRatios, normalizedRule.filters])
  let prepared = stable && poolCache.key === key ? poolCache.prepared : null
  if (!prepared) {
    if (bundle?.schemas.size) {
      const fieldIds = new Set(normalizedRule.filters.customFields.map((entry) => entry.fieldId))
      for (const quota of normalizedRule.quotas) for (const entry of quota.filters.customFields) fieldIds.add(entry.fieldId)
      if (fieldIds.size) candidates = withRandomFormulas(candidates, bundle.schemas, fieldIds)
    }
    prepared = prepareRandomPool(normalizedRule, candidates, previous)
    if (stable) Object.assign(poolCache, { key, prepared })
  }
  const pool = normalizedRule.allowRepeat ? prepared.pool : prepared.uniquePool

  if (!prepared.pool.length) throw new Error('没有可随机抽取的素材')
  if (!pool.length) throw new Error('当前随机策略没有可用素材')
  if (!normalizedRule.allowRepeat && count > pool.length) {
    throw new Error(`不重复模式最多生成 ${pool.length} 条`)
  }

  const random = normalizedRule.seed ? createSeededRandom(normalizedRule.seed) : randomFloat
  const quotaPools = prepareRandomQuotaPools(normalizedRule, candidates, previous)
  let selections
  if (quotaPools.length) {
    selections = selectRandomQuotas({ quotas: quotaPools, candidates: pool, count, allowRepeat: normalizedRule.allowRepeat,
      sample: (items, quantity, repeat) => repeat ? pickWithRepeat(items, quantity, random) : weightedSampleWithoutRepeat(items, quantity, random) }).selections
  } else if (normalizedRule.allowRepeat || count === 1) {
    // 单抽和有放回抽样不修改精确权重树。每轮独立传入随机源，不能缓存随机序列。
    prepared.sampler ??= createWeightedSampler(pool)
    selections = Array.from({ length: count }, () => prepared.sampler.pick(random))
  } else {
    selections = weightedSampleWithoutRepeat(pool, count, random)
  }
  prepared.sourceGroupCount ??= new Set(prepared.pool.map((item) => item.groupId).filter((id) => id !== null)).size || 1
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
    ...(normalizedRule.quotas.length ? { quotas: normalizedRule.quotas.map(quota => ({ count: quota.count, filters: compactCandidateFilters(quota.filters) })) } : {}),
    mixedMode: normalizedRule.weightMode === 'groupRatio',
    candidateCount: prepared.pool.length,
    uniqueCandidateCount: prepared.uniquePool.length,
    sourceGroupCount: prepared.sourceGroupCount,
    seed: normalizedRule.seed || undefined,
    excludePreviousResult: normalizedRule.excludePrevious || undefined,
    poolHash: prepared.poolHash ??= fingerprintPool(prepared.pool),
    poolSnapshot: prepared.poolSnapshot ??= snapshotPool(prepared.pool),
    selectionPoolSnapshot: prepared.selectionPoolSnapshot ??= snapshotPool(pool),
    diagnostics: prepared.diagnostics,
  }

  return {
    selections,
    values: selections.map((selection) => selection.value),
    itemIds: selections.map((selection) => selection.id),
    meta,
    diagnostics: prepared.diagnostics,
  }
}

function secureRandomWord() {
  if (randomBufferIndex >= randomBuffer.length) {
    randomFillSync(randomBuffer)
    randomBufferIndex = 0
  }
  return randomBuffer[randomBufferIndex++]
}

function secureRandomBytes(length) {
  const bytes = new Uint8Array(length)
  for (let offset = 0; offset < length; offset += 4) {
    const word = secureRandomWord()
    for (let index = 0; index < Math.min(4, length - offset); index += 1) bytes[offset + index] = word >>> (24 - index * 8)
  }
  return bytes
}

const randomFloat = Object.assign(() => {
  const high = secureRandomWord() >>> 11
  return (high * 0x100000000 + secureRandomWord()) / 0x20000000000000
}, { bytes: secureRandomBytes })

function createSeededRandom(seed) {
  return seededRandom(candidateText(seed))
}

function normalizeRandomWeight(value) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

function prepareRandomQuotaPools(rule, candidates, previous) {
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
    quotas: normalizeRandomQuotaRules(safeRule.quotas, normalizeSelectionCount(safeRule.count), normalizeCandidateFilters),
    excludePrevious: Boolean(safeRule.excludePrevious),
    excludeScope: ['itemId', 'uniqueKey', 'both'].includes(safeRule.excludeScope) ? safeRule.excludeScope : 'itemId',
    fairness,
    engine: safeRule.engine === 'client' ? 'client' : 'server',
  }
}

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

  // 只分配通过筛选的候选，避免多轮中间数组和逐项删除对象属性。
  const pool = []
  for (let order = 0; order < safeCandidates.length; order += 1) {
    if (!(order in safeCandidates)) continue
    const candidate = safeCandidates[order]
    if (!isRecord(candidate)) { diagnostics.emptyValueCount += 1; continue }
    if (candidate.enabled === false) { diagnostics.disabledCount += 1; continue }
    const value = candidateText(candidate.value)
    if (!value.trim()) { diagnostics.emptyValueCount += 1; continue }
    if (!candidateMatchesFilters(candidate, rule.filters)) { diagnostics.filterExcludedCount += 1; continue }
    if (groupRatioFor(rule, candidate.groupId) <= 0) { diagnostics.groupRatioExcludedCount += 1; continue }
    const baseWeight = baseCandidateWeight(candidate, rule, groupTotals)
    if (baseWeight <= 0) { diagnostics.zeroWeightCount += 1; continue }
    const uniqueKey = candidateText(candidate.uniqueKey).trim() ||
      `${candidateText(candidate.groupId) || 'none'}:id:${candidateText(candidate.id)}`
    const id = normalizedCandidateId(candidate.id)
    if (rule.excludePrevious && isPreviousExcluded({ id, uniqueKey }, rule, previousItemIds, previousUniqueKeys)) {
      diagnostics.previousExcludedCount += 1
      continue
    }
    const fairnessMultiplier = fairnessMultiplierFor(candidate, uniqueKey, rule.fairness, safePrevious, previousItemIds, previousUniqueKeys)
    const effectiveWeight = rule.weightMode === 'equal' ? fairnessMultiplier : baseWeight * fairnessMultiplier
    if (effectiveWeight <= 0) { diagnostics.fairnessExcludedCount += 1; continue }
    pool.push({
      id,
      groupId: normalizedGroupId(candidate.groupId),
      value,
      weight: effectiveWeight,
      uniqueKey,
      item: candidate.item,
      baseWeight,
      effectiveWeight,
      fairnessMultiplier,
      order,
    })
  }
  pool.sort(stableCandidateSort)
  normalizeGroupRatioWeights(pool, rule)
  const uniquePool = aggregateUniqueCandidates(pool)
  // 跨库同唯一键沿用代表项所属库；聚合后的实际抽样池也需要保持该库的配置比例。
  if (!rule.allowRepeat) normalizeGroupRatioWeights(uniquePool, rule)
  diagnostics.effectiveCandidateCount = pool.length
  diagnostics.uniqueCandidateCount = uniquePool.length
  return { pool, uniquePool, diagnostics }
}

function normalizeGroupRatioWeights(pool, rule) {
  if (rule.weightMode !== 'groupRatio') return
  const totals = new Map()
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

function baseCandidateWeight(candidate, rule, groupTotals) {
  const weight = rule.weightMode === 'equal' ? 1 : normalizeRandomWeight(candidate.weight ?? 1)
  if (weight <= 0) return 0
  if (rule.weightMode !== 'groupRatio') return weight

  const groupRatio = groupRatioFor(rule, candidate.groupId)
  const groupTotal = groupTotals.get(normalizedGroupId(candidate.groupId)) ?? 0
  return groupTotal > 0 ? (weight / groupTotal) * groupRatio : 0
}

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

function isPreviousExcluded(candidate, rule, previousItemIds, previousUniqueKeys) {
  if (!rule.excludePrevious) return false
  const itemId = candidateText(candidate.id)
  if (rule.excludeScope === 'itemId') return previousItemIds.has(itemId)
  if (rule.excludeScope === 'uniqueKey') return previousUniqueKeys.has(candidate.uniqueKey)
  return previousItemIds.has(itemId) || previousUniqueKeys.has(candidate.uniqueKey)
}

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

function createWeightedSampler(items) {
  const pool = items.filter(item => positiveFiniteWeight(item.weight) > 0)
  const weights = createExactWeightedPool(pool.map(item => positiveFiniteWeight(item.weight)))
  return {
    pick(random) {
      if (!items.length) throw new Error('没有可随机抽取的素材')
      if (!pool.length) throw new Error('当前随机策略没有可用素材')
      if (weights.total() === 1n) randomBigIntBelow(256n, random.bytes)
      return pool[weights.pick(random.bytes)]
    },
  }
}

function weightedSampleWithoutRepeat(items, count, random) {
  if (!count) return []
  const pool = items.filter(item => positiveFiniteWeight(item.weight) > 0)
  const weights = createExactWeightedPool(pool.map(item => positiveFiniteWeight(item.weight)))
  const selected = []
  // 与浏览器共用精确整数权重树，按剩余容量逐次抽取，不依赖浮点指数排名。
  for (let index = 0; index < Math.min(count, pool.length); index += 1) {
    if (weights.total() === 1n) randomBigIntBelow(256n, random.bytes)
    const selectedIndex = weights.pick(random.bytes)
    selected.push(pool[selectedIndex])
    weights.remove(selectedIndex)
  }
  return selected
}

function pickWithRepeat(pool, count, random) {
  const sampler = createWeightedSampler(pool)
  return Array.from({ length: count }, () => sampler.pick(random))
}

function stableCandidateSort(left, right) {
  return (
    (safeNumber(left.groupId) ?? 0) - (safeNumber(right.groupId) ?? 0) ||
    compareCodePoints(left.uniqueKey, right.uniqueKey) ||
    compareCodePoints(candidateText(left.id), candidateText(right.id)) ||
    left.order - right.order
  )
}

function compareCodePoints(left, right) {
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

function fingerprintPool(pool) {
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

function snapshotPool(pool, limit = 200) {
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

function toStringSet(values) {
  if (Array.isArray(values) || values instanceof Set) {
    return new Set([...values].map(candidateText))
  }
  return new Set()
}

function candidateText(value) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}

function normalizeGroupRatios(value) {
  if (!isRecord(value)) return undefined
  const ratios = {}
  Object.entries(value).forEach(([key, ratio]) => {
    const groupId = Number(key)
    if (Number.isFinite(groupId)) ratios[groupId] = normalizeRandomWeight(ratio)
  })
  return Object.keys(ratios).length ? ratios : undefined
}

function normalizeCandidateFilters(value) {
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
  if (filters.itemIds !== null) compact.itemIds = filters.itemIds
  if (filters.tags.length && filters.tagMatch === 'all') compact.tagMatch = 'all'
  if (filters.customFields.length) compact.customFields = filters.customFields
  return Object.keys(compact).length ? compact : undefined
}

const selectedItemLookups = new WeakMap()

function candidateMatchesFilters(candidate, filters) {
  if (filters.itemIds !== null) {
    let ids = selectedItemLookups.get(filters)
    if (!ids) { ids = new Set(filters.itemIds); selectedItemLookups.set(filters, ids) }
    if (!ids.has(Number(candidate.id))) return false
  }
  if (filters.groupIds.length && !filters.groupIds.includes(normalizedGroupId(candidate.groupId) ?? 0)) return false
  if (filters.itemTypes.length) {
    const itemType = candidateText(candidate.itemType || recordValue(candidate.item, 'itemType')).trim().toLowerCase()
    if (!filters.itemTypes.includes(itemType)) return false
  }
  if (filters.customFields.length && !filters.customFields.every((filter) => customFieldValueMatches(candidate.customFields?.[filter.fieldId] ?? null, filter))) return false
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

function recordValue(record, key) {
  if (!isRecord(record)) return undefined
  return record[key]
}

function groupRatioFor(rule, groupId) {
  const key = safeNumber(groupId)
  return normalizeRandomWeight(key === undefined ? 1 : rule.groupRatios?.[key] ?? 1)
}

function normalizedGroupId(groupId) {
  return safeNumber(groupId) ?? null
}

function normalizedCandidateId(id) {
  if (typeof id === 'string') return id
  if (typeof id === 'number' && Number.isFinite(id)) return id
  return candidateText(id)
}

function normalizeSelectionCount(value) {
  const count = Math.floor(safeNumber(value) ?? 1)
  if (!Number.isFinite(count)) return 1
  return Math.min(MAX_RANDOM_SELECTION_COUNT, Math.max(1, count))
}

function normalizeSnapshotLimit(value) {
  const count = Math.floor(safeNumber(value) ?? 200)
  if (!Number.isFinite(count)) return 200
  return Math.min(MAX_RANDOM_POOL_SNAPSHOT, Math.max(0, count))
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function roundSnapshotNumber(value) {
  return Math.round(value * 1_000_000) / 1_000_000
}

function positiveFiniteWeight(value) {
  return Math.max(0, safeNumber(value) ?? 0)
}
