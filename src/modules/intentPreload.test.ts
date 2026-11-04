import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useRandomGenerationExecution } from './useRandomGenerationExecution'

const warmups = vi.hoisted(() => ({ result: vi.fn<() => Promise<unknown>>() }))
vi.mock('./appLazyLoaders', async (original) => ({ ...await original<typeof import('./appLazyLoaders')>(), preloadResultPresentation: warmups.result }))

function generationOptions() {
  const item = { id: 1, groupId: 1, itemType: 'text', title: '示例', value: '**完整结果** $x^2$', enabled: true, weight: 1, assetCount: 0 }
  const noop = vi.fn()
  const setterStubs: Record<string, unknown> = {}
  return {
    applyData: noop,
    backend: { generateServerRandomSelection: vi.fn(() => Promise.resolve({ selections: [{ item, value: item.value, uniqueKey: 'one' }], meta: {} })), getMaterialDetail: vi.fn(), loadHistoryDetail: vi.fn(() => Promise.resolve({ payload: null, assets: [] })), saveGenerationHistory: vi.fn(() => Promise.resolve({ historyId: 1 })) },
    feedback: { beginGeneration: vi.fn(() => 'loop'), recordGenerationOutcome: noop, linkGenerationHistory: noop },
    refs: { abortController: { current: null }, cancelRequested: { current: false } },
    requestConfirm: vi.fn(() => Promise.resolve(true)), runAction: vi.fn(async (action: () => Promise<void>) => { await action(); return true }),
    setters: new Proxy(setterStubs, { get: (target, key) => target[String(key)] ?? noop }), updateActiveWorkspaceModule: noop,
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
    expect(options.backend.loadHistoryDetail).not.toHaveBeenCalled()
    expect(warmups.result.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(options.backend.generateServerRandomSelection).mock.invocationCallOrder[0])
    expect(options.backend.saveGenerationHistory).toHaveBeenCalledWith(expect.objectContaining({ result: '**完整结果** $x^2$' }), expect.anything())
  })
  it.each([true, false])('混合库中重复抽到同一张图时保持顺序，可兼容旧服务。随抽取返回附件 = %s', async (inline) => {
    const options = generationOptions()
    const backend = options.backend
    const random = vi.mocked(backend.generateServerRandomSelection)
    const fixture = await random({} as Parameters<typeof random>[0])
    random.mockClear()
    const first = fixture.selections[0]
    const asset = { id: 42, itemId: first.item.id, fileName: '图.png', mimeType: 'image/png', fileSize: 10, sortOrder: 0, dataUrl: null }
    const selected = { ...first, item: { ...first.item, assetCount: 1 } }
    Object.assign(options.state, { generationCount: 2, allowRepeat: true, generationSourceScope: { kind: 'custom', groupIds: [1, 2] }, activeMixedGroupIds: [1, 2] })
    random.mockResolvedValue({ ...fixture, selections: [selected, selected], ...(inline ? { assetsByItem: { [first.item.id]: [asset] } } : {}) })
    vi.mocked(backend.getMaterialDetail).mockResolvedValue({ item: selected.item, assets: [asset] })
    const setPayload = options.setters.setResultMediaPayload = vi.fn<typeof options.setters.setResultMediaPayload>()
    const setAssets = options.setters.setResultMediaAssets = vi.fn<typeof options.setters.setResultMediaAssets>()
    const setText = options.setters.setResultText = vi.fn<typeof options.setters.setResultText>()
    await useRandomGenerationExecution(options).generate()
    expect(backend.getMaterialDetail).toHaveBeenCalledTimes(inline ? 0 : 1)
    expect(setPayload).toHaveBeenCalledOnce()
    expect(setPayload.mock.calls[0][0]).toMatchObject({ sequence: [1, 1], items: { 1: { assetIds: [42] } } })
    expect(setAssets).toHaveBeenCalledExactlyOnceWith([asset])
    expect(setText).toHaveBeenCalledTimes(1)
    expect(backend.loadHistoryDetail).toHaveBeenCalledTimes(1)
    expect(backend.saveGenerationHistory).toHaveBeenCalledWith(expect.objectContaining({ resultItemIds: [1, 1] }), expect.anything())
  })
  it('does not replace a newer draft when a saved media snapshot arrives late', async () => {
    const options = generationOptions()
    const random = vi.mocked(options.backend.generateServerRandomSelection)
    const fixture = await random({} as Parameters<typeof random>[0])
    const selected = { ...fixture.selections[0], item: { ...fixture.selections[0].item, assetCount: 1 } }
    random.mockResolvedValue({ ...fixture, selections: [selected], assetsByItem: { [selected.item.id]: [] } })
    let finishDetail!: (detail: Awaited<ReturnType<typeof options.backend.loadHistoryDetail>>) => void
    vi.mocked(options.backend.loadHistoryDetail).mockImplementation(() => new Promise((resolve) => { finishDetail = resolve }))
    const setPayload = options.setters.setResultMediaPayload = vi.fn<typeof options.setters.setResultMediaPayload>()
    const setAssets = options.setters.setResultMediaAssets = vi.fn<typeof options.setters.setResultMediaAssets>()
    const setSource = options.setters.setResultSource = vi.fn<typeof options.setters.setResultSource>()
    const applyMedia = options.setters.applySavedResultMedia = vi.fn<typeof options.setters.applySavedResultMedia>()
    await useRandomGenerationExecution(options).generate()
    const payload = setPayload.mock.calls[0][0]
    const assets = setAssets.mock.calls[0][0]
    const source = setSource.mock.calls[0][0]
    const savedPayload = { version: 1, sequence: [], items: {} }
    finishDetail({ text: '', payload: savedPayload, assets: [] })
    await Promise.resolve()
    expect(applyMedia).toHaveBeenCalledOnce()
    const [expected, media] = applyMedia.mock.calls[0]
    expect(expected.resultRows).toHaveLength(1)
    expect(expected.resultMediaPayload).toBe(payload)
    expect(expected.resultMediaAssets).toBe(assets)
    expect(media).toEqual({ resultMediaPayload: savedPayload, resultMediaAssets: [] })
    expect(setPayload).toHaveBeenCalledOnce()
    expect(setAssets).toHaveBeenCalledOnce()
    const sourceUpdate = setSource.mock.calls[1][0]
    expect(typeof sourceUpdate).toBe('function')
    if (typeof sourceUpdate !== 'function') return
    expect(sourceUpdate(source as never)).toMatchObject({ historyId: 1 })
    const nextSource = { historyId: 2, label: 'newer result' }
    expect(sourceUpdate(nextSource)).toBe(nextSource)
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