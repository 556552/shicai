import { describe, expect, test } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { RandomSimulationRow, RandomStatsRow } from './appSupport'
import { buildFairnessRateRows, RandomFairnessAnalysisPanel } from './randomPanels'

const sample = (itemId: number, expectedRate: number, hits: number): RandomSimulationRow => ({ itemId, value: `候选 ${itemId}`, expectedRate, hits, rate: 0, deviation: 0 })

// 原有差分参照把累计历史当同一实验；此处直接约束样本单位及完整概率质量，避免保留错误口径。
describe('随机诊断的实验边界', () => {
  test('compares observations and expectations from the same simulation, including zero hits', () => {
    const rows = buildFairnessRateRows([sample(1, 0.4, 0), ...Array.from({ length: 10 }, (_, index) => sample(index + 2, 0.06, 10))])
    expect(rows[0]).toMatchObject({ itemId: 1, expectedRate: 0.4, actualRate: 0, deviation: 0.4 })
    expect(rows.reduce((sum, row) => sum + row.expectedRate, 0)).toBeCloseTo(1, 12)
    expect(rows.reduce((sum, row) => sum + row.actualRate, 0)).toBeCloseTo(1, 12)
  })

  test('uses observed counts rather than stale rates or deviation fields', () => {
    const source = [sample(1, 0.75, 3), sample(2, 0.25, 1)]
    const before = structuredClone(source)
    expect(buildFairnessRateRows(source).map(row => [row.actualRate, row.expectedRate, row.deviation]))
      .toEqual([[0.75, 0.75, 0], [0.25, 0.25, 0]])
    expect(source).toEqual(before)
    expect(buildFairnessRateRows([])).toEqual([])
  })

  test('does not derive probabilities from differently weighted cumulative history', () => {
    // 每轮不放回抽两项时，9:1 权重也必然各中一次，不能以单抽90:10误报40%偏差。
    const rows = [9, 1].map((weight, index) => ({ itemId: index + 1, groupId: 1, title: null, value: `历史 ${index}`,
      enabled: true, weight, hitCount: 100, missRounds: 0 })) as RandomStatsRow[]
    const html = renderToStaticMarkup(createElement(RandomFairnessAnalysisPanel, { rows, simulationRows: [], weightMode: 'item', groupRatios: {}, pityAfterMisses: 8 }))
    expect(html).toContain('历史累计可能来自不同规则和候选范围')
    expect(html).toContain('尚未模拟')
    expect(html).not.toContain('高权重但实际命中偏低')
    expect(html).not.toContain('40.00%')
    expect(html).not.toContain('同次模拟：期望 vs 实测频率')
  })

  test('never fills filtered-out simulation identities with historical weights', () => {
    const rows = [1, 2, 3].map(itemId => ({ itemId, groupId: 1, title: null, value: `历史 ${itemId}`,
      enabled: true, weight: 1, hitCount: 50, missRounds: 0 })) as RandomStatsRow[]
    const simulationRows = [sample(1, 1, 20)]
    const html = renderToStaticMarkup(createElement(RandomFairnessAnalysisPanel, { rows, simulationRows, weightMode: 'item', groupRatios: {}, pityAfterMisses: 8 }))
    expect(html).toContain('候选 1')
    expect(html).not.toContain('历史 2')
    expect(html).not.toContain('33.33%')
    expect(buildFairnessRateRows(simulationRows).reduce((sum, row) => sum + row.expectedRate, 0)).toBe(1)
  })

  test('aggregates counts once and sorts existing narrow rows without repeated pool scans', () => {
    let reads = 0
    const samples = Array.from({ length: 10_001 }, (_, index) => {
      const row = sample(index + 1, 1 / 10_001, index % 5)
      Object.defineProperty(row, 'hits', { get: () => { reads += 1; return index % 5 } })
      return row
    })
    expect(buildFairnessRateRows(samples)).toHaveLength(samples.length)
    expect(reads).toBeLessThanOrEqual(samples.length * 3)
  })
})