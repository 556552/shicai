import { describe, expect, it, vi } from 'vitest'
import type { AppData, MaterialItem, RandomSimulationRow } from './appSupport'
import type { RandomCandidateFilters } from '../randomEngine'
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
    state: { activeMixedGroupIds: [], allowRepeat, browserMode: true,
      data: { groups: [{ id: 1, enabledCount: items.length }], materialPage: { hasMore: false } } as unknown as AppData, enabledItems: items,
      excludePreviousResult: false, generationSourceScope: null, generationWeightMode: 'item', groupRatios: {},
      lastGeneratedItemIds: new Set(), lastGeneratedUniqueKeys: new Set(), randomExcludeScope: 'itemId',
      randomBaseFilters: {}, randomQuotaRules: [], recentHistoryExcludeCount: 0,
      randomFairnessRule: { enabled: false }, randomSeed: 'simulation-probability', randomSimulationRunning: false,
      randomStatsRows: [], selectedGroup: null, selectedGroupId: 1, statusOk: false, useMixedGroups: false },
  }
  return { ...createSimulationActions(options), getRows: () => results, notice, options }
}

describe('random simulation probabilities', () => {
  it.each<RandomCandidateFilters>([
    { tags: ['keep'] },
    { itemTypes: ['image'] },
    { customFields: [{ fieldId: 'difficulty', operator: 'eq', value: 'hard' }] },
    { itemIds: [1] },
  ])('uses the current generation filters: %j', async (filters) => {
    const items = [item(1), item(2)]
    Object.assign(items[0], { tags: ['keep'], itemType: 'image', customFields: { difficulty: 'hard' } })
    const run = simulation(items, true)
    run.options.state.randomBaseFilters = filters
    await createSimulationActions(run.options).runRandomSimulation(30)
    expect(run.getRows()).toEqual([{ itemId: 1, value: '素材 1', hits: 30, expectedRate: 1, rate: 1, deviation: 0 }])
  })

  it('does not broaden an explicitly empty item scope', async () => {
    const run = simulation([item(1)], true)
    run.options.state.randomBaseFilters = { itemIds: [] }
    await createSimulationActions(run.options).runRandomSimulation(1)
    expect(run.getRows()).toEqual([])
    expect(run.notice).toHaveBeenCalledWith('没有可随机抽取的素材')
  })

  it.each(['quota', 'history'] as const)('rejects unsupported %s constraints instead of ignoring them', async (constraint) => {
    const run = simulation([item(1)], true)
    if (constraint === 'quota') run.options.state.randomQuotaRules = [{ scope: 'tag', value: 'keep', count: 1, label: 'keep' }]
    else run.options.state.recentHistoryExcludeCount = 1
    await createSimulationActions(run.options).runRandomSimulation(1)
    expect(run.getRows()).toEqual([])
    expect(run.notice).toHaveBeenCalledWith(expect.stringContaining('单抽概率模拟暂不支持'))
    expect(run.options.backend.loadRandomItemStats).not.toHaveBeenCalled()
  })

  it('rejects incomplete offline candidates and clears old simulation results', async () => {
    const run = simulation([item(1)], true)
    await run.runRandomSimulation(1)
    expect(run.getRows()).toHaveLength(1)
    run.options.state.data!.groups[0].enabledCount = 2
    await createSimulationActions(run.options).runRandomSimulation(1)
    expect(run.getRows()).toEqual([])
    expect(run.notice).toHaveBeenLastCalledWith('无法确认完整模拟候选池，请恢复服务后重试')
  })

  it('loads the generation source group instead of the selected library', async () => {
    const run = simulation([item(1)], true)
    run.options.state.statusOk = true
    run.options.state.generationSourceScope = { kind: 'group', groupId: 2, categoryId: null }
    vi.mocked(run.options.backend.loadItemsForGroups).mockResolvedValue([{ ...item(2), groupId: 2 }])
    await createSimulationActions(run.options).runRandomSimulation(1)
    expect(run.options.backend.loadItemsForGroups).toHaveBeenCalledWith([2])
    expect(run.getRows()[0]?.itemId).toBe(2)
  })

  it('intersects explicit material selection with the current filters', async () => {
    const run = simulation([item(1), item(2), item(3)], true)
    run.options.state.generationSourceScope = { kind: 'group', groupId: 1, categoryId: null, itemSelection: { mode: 'selected', itemIds: [1, 2] } }
    run.options.state.randomBaseFilters = { itemIds: [2, 3] }
    await createSimulationActions(run.options).runRandomSimulation(30)
    expect(run.getRows().map((row) => row.itemId)).toEqual([2])
    expect(run.getRows()[0].hits).toBe(30)
  })

  it('rejects a selected scope containing a missing material', async () => {
    const run = simulation([item(1)], true)
    run.options.state.generationSourceScope = { kind: 'group', groupId: 1, categoryId: null, itemSelection: { mode: 'selected', itemIds: [1, 2] } }
    run.options.state.randomBaseFilters = { itemIds: [1, 2] }
    await createSimulationActions(run.options).runRandomSimulation(1)
    expect(run.getRows()).toEqual([])
    expect(run.notice).toHaveBeenCalledWith('已选素材不再全部属于当前候选池，请重新选择')
  })

  it.each([true, false])('keeps expected rates for selected items beyond the snapshot limit (repeat=%s)', async (allowRepeat) => {
    const items = Array.from({ length: 10_001 }, (_, index) => item(index + 1, index === 10_000 ? 1_000_000 : 0.001))
    const run = simulation(items, allowRepeat)
    await run.runRandomSimulation(1)
    expect(run.notice).toHaveBeenLastCalledWith('已完成 1 次单抽概率模拟（保持当前状态，不推进历史）')
    const [row] = run.getRows()
    expect(row.itemId).toBe(10_001)
    expect(row.expectedRate).toBeCloseTo(1_000_000 / 1_000_010, 12)
    expect(run.getRows()).toHaveLength(10_001)
    expect(run.getRows().reduce((sum, entry) => sum + entry.expectedRate, 0)).toBeCloseTo(1, 10)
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

  it('reports an automatic seed that reproduces the exact experiment when copied into the seed field', async () => {
    const run = simulation([item(1), item(2, 3)], true)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(12345)
    try {
      run.options.state.randomSeed = ''
      await createSimulationActions(run.options).runRandomSimulation(20)
      const original = structuredClone(run.getRows())
      expect(run.notice).toHaveBeenLastCalledWith(expect.stringContaining('复现种子：simulation:12345'))
      run.options.state.randomSeed = 'simulation:12345'
      await createSimulationActions(run.options).runRandomSimulation(20)
      expect(run.getRows()).toEqual(original)
    } finally { clock.mockRestore() }
  })

  it('retains unhit candidates and a complete probability distribution', async () => {
    const run = simulation([item(1), item(2), item(3)], true)
    await run.runRandomSimulation(1)
    expect(run.getRows()).toHaveLength(3)
    expect(run.getRows().filter(row => row.hits === 0)).toHaveLength(2)
    expect(run.getRows().reduce((sum, row) => sum + row.expectedRate, 0)).toBeCloseTo(1, 12)
    expect(run.getRows().reduce((sum, row) => sum + row.hits, 0)).toBe(1)
  })

  it('rejects offline fairness state rather than treating a display page as complete', async () => {
    const run = simulation([item(1)], true)
    run.options.state.randomFairnessRule = { enabled: true, mode: 'pity' }
    await createSimulationActions(run.options).runRandomSimulation(1)
    expect(run.getRows()).toEqual([])
    expect(run.notice).toHaveBeenCalledWith('无法确认完整公平状态，请恢复服务后重试模拟')
  })

  it('admits only one run before React can update the running state', async () => {
    const run = simulation([item(1)], true)
    run.options.state.statusOk = true
    let resolveItems: (items: MaterialItem[]) => void = () => undefined
    vi.mocked(run.options.backend.loadItemsForGroups).mockReturnValue(new Promise(resolve => { resolveItems = resolve }))
    const actions = createSimulationActions(run.options)
    const first = actions.runRandomSimulation(2)
    const duplicate = actions.runRandomSimulation(2)
    expect(run.options.backend.loadItemsForGroups).toHaveBeenCalledTimes(1)
    resolveItems([item(1)])
    await Promise.all([first, duplicate])
    expect(run.getRows()[0].hits).toBe(2)
    expect(run.options.applyRandomStats).not.toHaveBeenCalled()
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