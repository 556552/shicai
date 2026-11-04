import { describe, expect, it, vi } from 'vitest'
import type { MaterialItem, RandomSimulationRow } from './appSupport'
import { useRandomSimulation as createSimulationActions } from './useRandomSimulation'

function item(id: number, weight = 1): MaterialItem {
  return { id, groupId: 1, revision: 1, value: `素材 ${id}`, itemType: 'text', title: null,
    weight, enabled: true, contentHash: String(id).padStart(5, '0'), assetCount: 0, createdAt: '', updatedAt: '' }
}

function simulation(items: MaterialItem[], allowRepeat: boolean) {
  let results: RandomSimulationRow[] = []
  const rows: Parameters<typeof createSimulationActions>[0]['setters']['setRandomSimulationRows'] = (value) => {
    results = typeof value === 'function' ? value(results) : value
  }
  const notice = vi.fn()
  const options: Parameters<typeof createSimulationActions>[0] = {
    applyRandomStats: vi.fn(), requestConfirm: vi.fn(), runAction: vi.fn(), setNotice: notice,
    backend: { clearRandomStats: vi.fn(), loadItemsForGroups: vi.fn(), loadRandomStats: vi.fn(), loadRandomItemStats: vi.fn(), loadSmartViewItems: vi.fn(), exportTextFile: vi.fn() },
    setters: { setRandomSimulationRows: rows, setRandomSimulationRunning: vi.fn() },
    state: { activeMixedGroupIds: [], allowRepeat, browserMode: true, data: null, enabledItems: items,
      excludePreviousResult: false, generationSourceScope: null, generationWeightMode: 'item', groupRatios: {},
      lastGeneratedItemIds: new Set(), lastGeneratedUniqueKeys: new Set(), randomExcludeScope: 'itemId',
      randomFairnessRule: { enabled: false }, randomSeed: 'simulation-probability', randomSimulationRunning: false,
      randomStatsRows: [], selectedGroup: null, selectedGroupId: 1, statusOk: false, useMixedGroups: false },
  }
  return { ...createSimulationActions(options), getRows: () => results, notice, options }
}

describe('random simulation probabilities', () => {
  it.each([true, false])('keeps expected rates for selected items beyond the snapshot limit (repeat=%s)', async (allowRepeat) => {
    const items = Array.from({ length: 10_001 }, (_, index) => item(index + 1, index === 10_000 ? 1_000_000 : 0.001))
    const run = simulation(items, allowRepeat)
    await run.runRandomSimulation(1)
    expect(run.notice).toHaveBeenLastCalledWith('已完成 1 次随机模拟')
    const [row] = run.getRows()
    expect(row.itemId).toBe(10_001)
    expect(row.expectedRate).toBeCloseTo(1_000_000 / 1_000_010, 12)
    expect(row.deviation).toBeCloseTo(1 - row.expectedRate, 12)
  })

  it('loads fairness for candidates beyond the statistics display page', async () => {
    const items = Array.from({ length: 1001 }, (_, index) => item(index + 1, index === 1000 ? 1000 : 1))
    const run = simulation(items, true)
    run.options.state.statusOk = true
    run.options.state.randomFairnessRule = { enabled: true, mode: 'pity', pityAfterMisses: 1, longMissedBoost: 1, maxBoost: 3 }
    vi.mocked(run.options.backend.loadItemsForGroups).mockResolvedValue(items)
    vi.mocked(run.options.backend.loadRandomStats).mockResolvedValue([])
    vi.mocked(run.options.backend.loadRandomItemStats).mockResolvedValue({ '1001': { missRounds: 20 } })
    // 实际执行重新读取这一轮的状态，避免测试依赖旧闭包。
    await createSimulationActions(run.options).runRandomSimulation(30)
    const heavy = run.getRows().find((row) => row.itemId === 1001)
    expect(heavy?.expectedRate).toBe(0.75)
    expect(run.options.backend.loadRandomItemStats).toHaveBeenCalledWith(items.map((entry) => entry.id))
  })

  it('preserves combined content weights in simulated expected rates', async () => {
    const items = [item(1, 1_000_000), item(2, 1_000_000), item(3, 1_000_000)]
    items[1].contentHash = items[0].contentHash
    const run = simulation(items, false)
    await run.runRandomSimulation(1)
    const [row] = run.getRows()
    expect(row.expectedRate).toBe(row.itemId === 1 ? 2 / 3 : 1 / 3)
  })
})