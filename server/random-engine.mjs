import { randomFillSync } from 'node:crypto'
import { safeOptionalNumber as safeNumber } from './utils/numbers.mjs'
import { isPlainObject as isRecord } from './utils/validation.mjs'
import { normalizeRandomQuotaRules } from '../shared/randomQuotaRules.mjs'
import { selectRandomQuotas, RANDOM_QUOTA_MAX_EDGES } from '../shared/randomQuotaSelection.mjs'
import { customFieldValueMatches, normalizeCustomFieldFilters } from '../shared/customFields.mjs'
import { createSeededRandom as seededRandom } from '../shared/seededRandom.mjs'

export const RANDOM_ENGINE_VERSION = 'weighted-v6'

const DEFAULT_RANDOM_RULE = { count: 1, allowRepeat: false }
const MAX_RANDOM_SELECTION_COUNT = 10_000
const MAX_RANDOM_WEIGHT = 1_000_000
const MAX_RANDOM_POOL_SNAPSHOT = 10_000
const RANDOM_BUFFER_SIZE = 1024
const randomBuffer = new Uint32Array(RANDOM_BUFFER_SIZE)
let randomBufferIndex = RANDOM_BUFFER_SIZE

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
  const quotaPools = prepareRandomQuotaPools(normalizedRule, candidates, previous)
  const selections = quotaPools.length
    ? selectRandomQuotas({ quotas: quotaPools, candidates: pool, count, allowRepeat: normalizedRule.allowRepeat,
      sample: (items, quantity, repeat) => repeat ? pickWithRepeat(items, quantity, random) : weightedSampleWithoutRepeat(items, quantity, random) }).selections
    : normalizedRule.allowRepeat ? pickWithRepeat(pool, count, random) : weightedSampleWithoutRepeat(pool, count, random)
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

function randomFloat() {
  if (randomBufferIndex >= randomBuffer.length) {
    randomFillSync(randomBuffer)
    randomBufferIndex = 0
  }
  // 与浏览器一致使用 53 位安全随机数；取熵失败直接中止，避免固定结果。
  const high = randomBuffer[randomBufferIndex++] >>> 11
  const low = randomBuffer[randomBufferIndex++]
  return (high * 0x100000000 + low) / 0x20000000000000
}

function createSeededRandom(seed) {
  return seededRandom(candidateText(seed))
}

function safeRandomUnit(random) {
  if (random === randomFloat) return random()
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
      if (!candidateMatchesFilters(candidate, rule.filters)) {
        diagnostics.filterExcludedCount += 1
        return false
      }
      return true
    })
    .map(({ candidate, order }) => {
      const value = candidateText(candidate.value)
      const baseWeight = baseCandidateWeight(candidate, rule, groupTotals)
      const groupRatio = groupRatioFor(rule, candidate.groupId)
      const uniqueKey = candidateText(candidate.uniqueKey).trim() ||
        `${candidateText(candidate.groupId) || 'none'}:id:${candidateText(candidate.id)}`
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
    .map((candidate) => {
      const output = { ...candidate }
      delete output.groupRatio
      return output
    })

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

function createWeightedSampler(items, random) {
  const pool = items
    .map((item) => ({ item, weight: positiveFiniteWeight(item.weight) }))
    .filter((entry) => entry.weight > 0)
  const cumulativeWeights = []
  let totalWeight = 0
  const maxWeight = pool.reduce((max, entry) => Math.max(max, entry.weight), 0)
  // 极端外部权重统一缩放，避免溢出且保持相对概率。
  const scale = maxWeight >= Number.MAX_VALUE / pool.length / 2 ? maxWeight : 1
  for (const entry of pool) {
    totalWeight += entry.weight / scale
    cumulativeWeights.push(totalWeight)
  }

  return {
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

function weightedSampleWithoutRepeat(items, count, random) {
  if (!count) return []
  const selected = []
  items.forEach((item, order) => {
    const weight = positiveFiniteWeight(item.weight)
    if (weight <= 0) return
    const entry = {
      item,
      order,
      score: -Math.log(Math.max(Number.MIN_VALUE, safeRandomUnit(random))) / weight,
    }

    if (selected.length < count) {
      selected.push(entry)
      siftWeightedSampleUp(selected, selected.length - 1)
      return
    }
    if (compareWeightedSampleEntries(entry, selected[0]) >= 0) return
    selected[0] = entry
    siftWeightedSampleDown(selected, 0)
  })

  return selected.sort(compareWeightedSampleEntries).map((entry) => entry.item)
}

function compareWeightedSampleEntries(left, right) {
  return left.score - right.score || left.order - right.order
}

// 只保留分数最小的 count 项，避免小批量抽取时对整个候选池再次排序。
function siftWeightedSampleUp(heap, start) {
  let index = start
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2)
    if (compareWeightedSampleEntries(heap[parent], heap[index]) >= 0) return
    const current = heap[index]
    heap[index] = heap[parent]
    heap[parent] = current
    index = parent
  }
}

function siftWeightedSampleDown(heap, start) {
  let index = start
  while (true) {
    const left = index * 2 + 1
    if (left >= heap.length) return
    const right = left + 1
    const largest = right < heap.length && compareWeightedSampleEntries(heap[right], heap[left]) > 0
      ? right
      : left
    if (compareWeightedSampleEntries(heap[index], heap[largest]) >= 0) return
    const current = heap[index]
    heap[index] = heap[largest]
    heap[largest] = current
    index = largest
  }
}

function pickWithRepeat(pool, count, random) {
  const sampler = createWeightedSampler(pool, random)
  return Array.from({ length: count }, () => sampler.pick())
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
    const token = `${candidateText(item.id)}|${candidateText(item.groupId)}|${item.uniqueKey}|${item.weight.toFixed(8)};`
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
  const itemType = candidateText(candidate.itemType || recordValue(candidate.item, 'itemType')).trim().toLowerCase()
  if (filters.itemTypes.length && !filters.itemTypes.includes(itemType)) return false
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
