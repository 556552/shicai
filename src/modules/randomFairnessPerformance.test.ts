import { describe, expect, test } from 'vitest'
import { normalizeRandomWeight, type RandomWeightMode } from '../randomEngine'
import type { RandomSimulationRow, RandomStatsRow } from './appSupport'
import { buildFairnessRateRows } from './randomPanels'

// 保留改造前的计算作为差分参照，覆盖概率回退、分组配比及稳定排序。
function randomStatsLabel(row: Pick<RandomStatsRow, 'title' | 'value'>) {
  return row.title?.trim() || row.value
}

function randomStatsWeight(row: RandomStatsRow, weightMode: RandomWeightMode) {
  if (!row.enabled) return 0
  if (weightMode === 'equal') return 1
  return normalizeRandomWeight(row.weight)
}

function expectedRateFromStats(row: RandomStatsRow, rows: RandomStatsRow[], weightMode: RandomWeightMode, groupRatios: Record<number, number>) {
  if (!row.enabled) return 0
  if (weightMode === 'groupRatio') {
    const groupTotals = new Map<number, number>()
    for (const item of rows) {
      const weight = normalizeRandomWeight(item.weight)
      if (!item.enabled || weight <= 0) continue
      groupTotals.set(item.groupId, (groupTotals.get(item.groupId) ?? 0) + weight)
    }
    const weightedRows = rows.map((item) => {
      const weight = normalizeRandomWeight(item.weight)
      const groupTotal = groupTotals.get(item.groupId) ?? 0
      const ratio = normalizeRandomWeight(groupRatios[item.groupId] ?? 1)
      return item.enabled && weight > 0 && groupTotal > 0 ? (weight / groupTotal) * ratio : 0
    })
    const total = weightedRows.reduce((sum, value) => sum + value, 0)
    const index = rows.findIndex((item) => item.itemId === row.itemId)
    return total > 0 && index >= 0 ? weightedRows[index] / total : 0
  }
  const total = rows.reduce((sum, item) => sum + randomStatsWeight(item, weightMode), 0)
  return total > 0 ? randomStatsWeight(row, weightMode) / total : 0
}

function referenceFairnessRateRows(
  rows: RandomStatsRow[],
  simulationRows: RandomSimulationRow[],
  weightMode: RandomWeightMode,
  groupRatios: Record<number, number>,
) {
  const totalHits = rows.reduce((sum, row) => sum + row.hitCount, 0)
  const expectedByItemId = new Map(simulationRows.map((row) => [String(row.itemId), row.expectedRate]))
  return rows
    .map((row) => {
      const actualRate = totalHits > 0 ? row.hitCount / totalHits : 0
      const expectedRate = expectedByItemId.get(String(row.itemId)) ?? expectedRateFromStats(row, rows, weightMode, groupRatios)
      return {
        actualRate,
        deviation: Math.abs(actualRate - expectedRate),
        expectedRate,
        hitCount: row.hitCount,
        itemId: row.itemId,
        label: randomStatsLabel(row),
        missRounds: row.missRounds,
        weight: row.weight,
      }
    })
    .sort((left, right) => right.deviation - left.deviation || right.hitCount - left.hitCount)
}

function statsRow(index: number, changes: Partial<RandomStatsRow> = {}): RandomStatsRow {
  return {
    itemId: index + 1, groupId: index % 13, itemType: 'text', title: index % 3 ? null : ` 标题 ${index} `,
    value: `素材 ${index}`, enabled: index % 7 !== 0, weight: (index % 11 + 1) / 3,
    uniqueKey: `text:${index}`, hitCount: index % 17, missRounds: index % 9,
    lastHitHistoryId: null, lastHitAt: null, updatedAt: null, ...changes,
  }
}

const modes: RandomWeightMode[] = ['equal', 'item', 'groupRatio']

describe('随机公平性计算', () => {
  test.each(modes)('%s 与原实现逐项一致', (mode) => {
    let seed = 20261028
    const next = (max: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max }
    const weights = [0, -1, 0.0001, 0.3333333, 1, 5, 1000001, Number.NaN, Number.POSITIVE_INFINITY]
    for (let sample = 0; sample < 120; sample += 1) {
      const rows = Array.from({ length: next(60) }, (_, index) => statsRow(index, {
        weight: weights[next(weights.length)], enabled: next(4) !== 0, hitCount: sample % 3 ? next(30) : 0,
        // 重复 ID 沿用分组配比模式中的首项规则；无效 ID 不应意外取得 Map 的 NaN 项。
        itemId: sample % 5 ? index + 1 : index % 7 === 0 ? Number.NaN : index % 10,
      }))
      const simulationRows = rows.filter(() => next(3) === 0).map((row) => ({
        itemId: row.itemId, expectedRate: next(3) ? next(100) / 100 : 0,
      })) as RandomSimulationRow[]
      const ratios = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [index, weights[next(weights.length)]]))
      expect(buildFairnessRateRows(rows, simulationRows, mode, ratios)).toEqual(referenceFairnessRateRows(rows, simulationRows, mode, ratios))
      expect(buildFairnessRateRows(rows, [], mode, ratios)).toEqual(referenceFairnessRateRows(rows, [], mode, ratios))
    }
  })

  test.each(modes)('%s 只聚合一次统计权重，不随每条概率重复扫描', (mode) => {
    let reads = 0
    let enabledReads = 0
    const rows = Array.from({ length: 1000 }, (_, index) => {
      const row = statsRow(index, { enabled: true })
      const weight = row.weight
      Object.defineProperty(row, 'enabled', { get: () => { enabledReads += 1; return true } })
      Object.defineProperty(row, 'weight', { get: () => { reads += 1; return weight } })
      return row
    })
    expect(buildFairnessRateRows(rows, [], mode, {})).toHaveLength(rows.length)
    expect(reads).toBeLessThanOrEqual(rows.length * 4)
    expect(enabledReads).toBeLessThanOrEqual(rows.length * 4)
  })

  test.each([true, false])('模拟已覆盖或只缺少停用条目时，不额外计算回退概率（全覆盖：%s）', (fullyCovered) => {
    let reads = 0
    const rows = Array.from({ length: 100 }, (_, index) => {
      const row = statsRow(index, { enabled: fullyCovered })
      Object.defineProperty(row, 'weight', { get: () => { reads += 1; return 1 } })
      return row
    })
    const simulationRows = (fullyCovered ? rows : rows.slice(0, 50)).map((row) => ({ itemId: row.itemId, expectedRate: 0 })) as RandomSimulationRow[]
    expect(buildFairnessRateRows(rows, simulationRows, 'groupRatio', {})).toHaveLength(rows.length)
    expect(reads).toBe(rows.length)
  })
})