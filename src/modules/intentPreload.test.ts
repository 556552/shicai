import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useRandomGenerationExecution } from './useRandomGenerationExecution'

const warmups = vi.hoisted(() => ({ result: vi.fn<() => Promise<unknown>>() }))
vi.mock('./appLazyLoaders', async (original) => ({ ...await original<typeof import('./appLazyLoaders')>(), preloadResultPresentation: warmups.result }))

function generationOptions() {
  const item = { id: 1, groupId: 1, itemType: 'text', title: '示例', value: '**完整结果** $x^2$', enabled: true, weight: 1, assetCount: 0 }
  const noop = vi.fn()
  return {
    applyData: noop,
    backend: { generateServerRandomSelection: vi.fn(() => Promise.resolve({ selections: [{ item, value: item.value, uniqueKey: 'one' }], meta: {} })), getMaterialDetail: vi.fn(), loadHistoryDetail: vi.fn(() => Promise.resolve({ payload: null, assets: [] })), saveGenerationHistory: vi.fn(() => Promise.resolve({ historyId: 1 })) },
    feedback: { beginGeneration: vi.fn(() => 'loop'), recordGenerationOutcome: noop, linkGenerationHistory: noop },
    refs: { abortController: { current: null }, cancelRequested: { current: false } },
    requestConfirm: vi.fn(() => Promise.resolve(true)), runAction: vi.fn(async (action: () => Promise<void>) => { await action(); return true }),
    setters: new Proxy({}, { get: () => noop }), updateActiveWorkspaceModule: noop,
    state: { data: { status: { ok: true }, settings: {}, groups: [] }, generationSourceScope: { kind: 'group', groupId: 1 }, selectedGroupId: 1, activeMixedGroupIds: [1], enabledItems: [], generationCount: 1, generationSourceLabel: '示例库', randomPoolRisk: { errors: [], availableCount: 1 }, randomSeed: '', randomQuotaRules: [], randomBaseFilters: {}, lastGeneratedItemIds: new Set(), lastGeneratedUniqueKeys: new Set(), outputFormat: 'lines', resultDisplayFormat: 'lines', outputTemplate: '', smartViews: [] },
  } as unknown as Parameters<typeof useRandomGenerationExecution>[0]
}

beforeEach(() => { vi.clearAllMocks(); warmups.result.mockImplementation(() => new Promise(() => {})) })
describe('用户意图时预热展示模块', () => {
  it('生成HTTP与预热并行，不等待尚未完成的模块', async () => {
    const options = generationOptions()
    const execution = useRandomGenerationExecution(options)
    expect(warmups.result).not.toHaveBeenCalled()
    await execution.generate()
    expect(warmups.result).toHaveBeenCalledTimes(1)
    expect(options.backend.generateServerRandomSelection).toHaveBeenCalledTimes(1)
    expect(warmups.result.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(options.backend.generateServerRandomSelection).mock.invocationCallOrder[0])
    expect(options.backend.saveGenerationHistory).toHaveBeenCalledWith(expect.objectContaining({ result: '**完整结果** $x^2$' }), expect.anything())
  })
  it.each(['invalid', 'declined', 'empty-source'])('未进入有效生成前不预热：%s', async (kind) => {
    const options = generationOptions()
    if (kind === 'invalid') options.state.randomPoolRisk.errors = ['没有素材']
    if (kind === 'declined') { Object.assign(options.state.data!.settings, { memoryEnabled: true, memoryAutoAddHistory: true, memoryMaxDailyReviews: 1 }); vi.mocked(options.requestConfirm).mockResolvedValue(false) }
    if (kind === 'empty-source') { options.state.generationSourceScope = { kind: 'custom', groupIds: [] }; options.state.activeMixedGroupIds = [] }
    await useRandomGenerationExecution(options).generate()
    expect(warmups.result).not.toHaveBeenCalled()
    expect(options.backend.generateServerRandomSelection).not.toHaveBeenCalled()
  })
  it('预热失败不改变实际生成与保存结果', async () => {
    warmups.result.mockRejectedValue(new Error('预取失败'))
    const options = generationOptions()
    await useRandomGenerationExecution(options).generate()
    expect(options.backend.saveGenerationHistory).toHaveBeenCalledTimes(1)
  })
  it('取消仍终止抽取且不保存；已经开始的预取不阻塞取消', async () => {
    const options = generationOptions()
    vi.mocked(options.backend.generateServerRandomSelection).mockImplementation((_payload, request) => new Promise((_resolve, reject) => {
      request?.signal?.addEventListener('abort', () => reject(new DOMException('已取消', 'AbortError')), { once: true })
    }))
    vi.mocked(options.runAction).mockImplementation(async (action) => { try { await action(); return true } catch { return false } })
    const execution = useRandomGenerationExecution(options)
    const pending = execution.generate()
    execution.cancelGeneration()
    await pending
    expect(warmups.result).toHaveBeenCalledTimes(1)
    expect(options.backend.saveGenerationHistory).not.toHaveBeenCalled()
    expect(options.refs.abortController.current).toBeNull()
  })
})