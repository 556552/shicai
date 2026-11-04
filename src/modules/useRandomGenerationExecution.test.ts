import { describe, expect, it, vi } from 'vitest'
import { useRandomGenerationExecution } from './useRandomGenerationExecution'

vi.mock('./appLazyLoaders', () => ({ preloadResultPresentation: vi.fn(() => Promise.resolve()) }))

function generationOptions() {
  const item = { id: 1, groupId: 1, itemType: 'text', title: null, value: '素材一', enabled: true, weight: 1, assetCount: 0 }
  const noop = vi.fn()
  const setResultRows = vi.fn()
  const setGenerationError = vi.fn()
  const setters = new Proxy({ setResultRows, setGenerationError }, {
    get: (target, key) => target[key as keyof typeof target] ?? noop,
  })
  const options = {
    applyData: noop,
    backend: {
      generateServerRandomSelection: vi.fn(() => Promise.reject(new Error('服务端暂不可用'))),
      getMaterialDetail: vi.fn(), loadHistoryDetail: vi.fn(),
      saveGenerationHistory: vi.fn(() => Promise.resolve({ historyId: 1 })),
    },
    feedback: { beginGeneration: vi.fn(() => 'loop'), recordGenerationOutcome: noop, linkGenerationHistory: noop },
    refs: { abortController: { current: null }, cancelRequested: { current: false } },
    requestConfirm: vi.fn(() => Promise.resolve(true)),
    runAction: vi.fn(async (action: () => Promise<void>) => {
      try { await action(); return true } catch { return false }
    }),
    setters, updateActiveWorkspaceModule: noop,
    state: {
      data: { status: { ok: true }, settings: {}, groups: [{ id: 1, enabledCount: 3 }],
        materialPage: { total: 1, limit: 200, offset: 0, hasMore: false } },
      generationSourceScope: { kind: 'group', groupId: 1 }, selectedGroupId: 1,
      activeMixedGroupIds: [], enabledItems: [item], generationCount: 1,
      generationSourceLabel: '测试库', randomPoolRisk: { errors: [], availableCount: 3 },
      randomSeed: 'complete-pool', randomQuotaRules: [], randomBaseFilters: {},
      lastGeneratedItemIds: new Set(), lastGeneratedUniqueKeys: new Set(),
      outputFormat: 'lines', resultDisplayFormat: 'lines', outputTemplate: '', smartViews: [],
      allowRepeat: false, generationWeightMode: 'equal', excludePreviousResult: false,
      recentHistoryExcludeCount: 0, randomExcludeScope: 'itemId', randomFairnessRule: { enabled: false },
    },
  } as unknown as Parameters<typeof useRandomGenerationExecution>[0]
  return { options, setResultRows, setGenerationError }
}

describe('random generation fallback pool', () => {
  it.each([true, false])('rejects a completed search page that omits candidates (online=%s)', async (online) => {
    const { options, setResultRows, setGenerationError } = generationOptions()
    options.state.data!.status.ok = online
    await useRandomGenerationExecution(options).generate()
    expect(setResultRows).not.toHaveBeenCalled()
    expect(setGenerationError).toHaveBeenLastCalledWith(expect.any(String))
    expect(options.backend.saveGenerationHistory).not.toHaveBeenCalled()
  })

  it('reports an unsuccessful draw without presenting the previous result as new', async () => {
    const { options, setResultRows } = generationOptions()
    expect(await useRandomGenerationExecution(options).generateWithOutcome()).toBe(false)
    expect(setResultRows).not.toHaveBeenCalled()
  })

  it('passes the actionable failure to a nested generation view', async () => {
    const { options } = generationOptions()
    const onFailure = vi.fn()
    options.state.generationSourceScope = { kind: 'group', categoryId: 1, groupId: 1, itemSelection: { mode: 'selected', itemIds: [1] } }
    expect(await useRandomGenerationExecution(options).generateWithOutcome(onFailure)).toBe(false)
    expect(onFailure).toHaveBeenCalledExactlyOnceWith('服务端暂不可用')
    options.state.randomPoolRisk.errors = ['配额合计超过生成数量，请调整数量']
    onFailure.mockClear()
    expect(await useRandomGenerationExecution(options).generateWithOutcome(onFailure)).toBe(false)
    expect(onFailure).toHaveBeenCalledExactlyOnceWith('配额合计超过生成数量，请调整数量')
  })

  it('reports generated content even when the subsequent history save fails', async () => {
    const { options, setResultRows } = generationOptions()
    options.state.data!.groups[0].enabledCount = 1
    options.backend.saveGenerationHistory = vi.fn(() => Promise.reject(new Error('历史保存失败')))
    expect(await useRandomGenerationExecution(options).generateWithOutcome()).toBe(true)
    expect(setResultRows).toHaveBeenCalledOnce()
  })

  it('keeps generated content but does not request a fullscreen result after cancelling history save', async () => {
    const { options, setResultRows, setGenerationError } = generationOptions()
    options.state.data!.groups[0].enabledCount = 1
    let beginSaving!: () => void
    const savingStarted = new Promise<void>((resolve) => { beginSaving = resolve })
    options.backend.saveGenerationHistory = vi.fn<typeof options.backend.saveGenerationHistory>((_payload, request) => {
      beginSaving()
      return new Promise((_resolve, reject) => request?.signal?.addEventListener('abort', () => reject(new DOMException('已取消', 'AbortError')), { once: true }))
    })
    const execution = useRandomGenerationExecution(options)
    const pending = execution.generateWithOutcome()
    await savingStarted
    execution.cancelGeneration()
    await expect(pending).resolves.toBe(false)
    expect(setResultRows).toHaveBeenCalledOnce()
    expect(setGenerationError).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('allows fallback when every enabled item in the source group is loaded', async () => {
    const { options, setResultRows, setGenerationError } = generationOptions()
    options.state.data!.groups[0].enabledCount = 1
    await useRandomGenerationExecution(options).generate()
    expect(setGenerationError).toHaveBeenCalledExactlyOnceWith(null)
    expect(setResultRows).toHaveBeenCalledOnce()
    expect(options.backend.saveGenerationHistory).toHaveBeenCalledOnce()
  })

  it.each(['path', 'selection'])('keeps rejected explicit sources from falling back to a stale local pool: %s', async (kind) => {
    const { options, setResultRows } = generationOptions()
    options.state.data!.groups[0].enabledCount = 1
    options.backend.generateServerRandomSelection = vi.fn(() => Promise.reject(new Error('生成来源已变化')))
    options.state.generationSourceScope = { kind: 'group', categoryId: 1, groupId: 1,
      ...(kind === 'path' ? { selectionPath: { categoryId: 1, libraryId: 1 } } : { itemSelection: { mode: 'selected', itemIds: [1] } }),
    }
    expect(await useRandomGenerationExecution(options).generateWithOutcome()).toBe(false)
    expect(setResultRows).not.toHaveBeenCalled()
  })

  it.each(['fairness', 'history'])('keeps server-only constraints when fallback would lose %s', async (kind) => {
    const { options, setResultRows, setGenerationError } = generationOptions()
    options.state.data!.groups[0].enabledCount = 1
    if (kind === 'fairness') options.state.randomFairnessRule = { enabled: true, mode: 'cooldown' }
    else options.state.recentHistoryExcludeCount = 2
    await useRandomGenerationExecution(options).generate()
    expect(setResultRows).not.toHaveBeenCalled()
    expect(setGenerationError).toHaveBeenCalledWith('服务端暂不可用')
  })

  it.each(['missing-count', 'wrong-group', 'duplicates', 'has-more', 'missing-data', 'mixed-source'])('rejects unproven candidate coverage: %s', async (kind) => {
    const { options, setResultRows, setGenerationError } = generationOptions()
    options.state.data!.status.ok = false
    options.state.data!.groups[0].enabledCount = 1
    if (kind === 'missing-count') delete options.state.data!.groups[0].enabledCount
    if (kind === 'wrong-group') options.state.enabledItems[0].groupId = 2
    if (kind === 'duplicates') {
      options.state.data!.groups[0].enabledCount = 2
      options.state.enabledItems.push({ ...options.state.enabledItems[0] })
    }
    if (kind === 'has-more') options.state.data!.materialPage!.hasMore = true
    if (kind === 'missing-data') options.state.data = null
    if (kind === 'mixed-source') {
      options.state.generationSourceScope = { kind: 'custom', groupIds: [1, 2] }
      options.state.activeMixedGroupIds = [1, 2]
    }
    await useRandomGenerationExecution(options).generate()
    expect(setResultRows).not.toHaveBeenCalled()
    expect(setGenerationError).toHaveBeenLastCalledWith(expect.any(String))
  })
})