import { describe, expect, it, vi } from 'vitest'
import { generateRandomSelection } from '../randomEngine'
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
  it('does not reuse a complete but outdated local pool after a version conflict', async () => {
    const { options, setResultRows } = generationOptions()
    options.state.data!.groups[0].enabledCount = 1
    options.backend.generateServerRandomSelection = vi.fn(() => Promise.reject(
      Object.assign(new Error('生成期间素材已变化'), { status: 409, code: 'RANDOM_SOURCE_CHANGED' }),
    ))
    expect(await useRandomGenerationExecution(options).generateWithOutcome()).toBe(false)
    expect(setResultRows).not.toHaveBeenCalled()
    expect(options.backend.saveGenerationHistory).not.toHaveBeenCalled()
  })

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

describe('bounded result formatting', () => {
  function useFormattingFixture() {
    const { options, setResultRows } = generationOptions()
    const item = options.state.enabledItems[0]
    const rows = ['甲\n乙🙂', '第二条'].map((value, index) => ({
      key: String(index), value, locked: false,
      selection: { id: index + 1, groupId: item.groupId, uniqueKey: String(index), value, weight: 1, item: { ...item, id: index + 1, value }, baseWeight: 1, effectiveWeight: 1, fairnessMultiplier: 1 },
    }))
    return { execution: useRandomGenerationExecution(options), rows, setResultRows }
  }

  it('counts every separator, index, table heading and template expansion before concatenation', () => {
    const { execution, rows } = useFormattingFixture()
    for (const format of ['lines', 'comma', 'space', 'tab', 'table', 'template'] as const) {
      for (const indexed of [false, true]) {
        const expected = execution.formatGeneratedRows(rows, format, indexed, '{序号}:{内容}:{标题}')
        expect(execution.formatGeneratedRows(rows, format, indexed, '{序号}:{内容}:{标题}', expected.length)).toBe(expected)
        expect(() => execution.formatGeneratedRows(rows, format, indexed, '{序号}:{内容}:{标题}', expected.length - 1)).toThrow('生成结果过长')
      }
    }
    expect(() => execution.formatGeneratedRows([], 'table', true, '', 4)).toThrow('生成结果过长')
  })

  it('rejects oversized temporary output without applying draft setters', async () => {
    const { execution, rows, setResultRows } = useFormattingFixture()
    await expect(execution.applyDraftRows(rows, { generatedAt: new Date().toISOString() }, '临时', 'template', false, '{内容}{内容}', undefined, { temporary: true, maxTextLength: 5 })).rejects.toThrow('生成结果过长')
    expect(setResultRows).not.toHaveBeenCalled()
  })

  it('enforces exact template operation boundaries including empty, unknown and fallback tokens', () => {
    const { execution, rows } = useFormattingFixture()
    const template = '{标题}{未知}{ content }'
    const expected = execution.formatGeneratedRows(rows, 'template', false, template)
    expect(execution.formatGeneratedRows(rows, 'template', false, template, undefined, 6)).toBe(expected)
    expect(() => execution.formatGeneratedRows(rows, 'template', false, template, undefined, 5)).toThrow('输出模板过于复杂')
    expect(execution.formatGeneratedRows(rows, 'template', false, '', undefined, 2)).toBe(rows.map((row) => row.value).join('\n'))
    expect(() => execution.formatGeneratedRows(rows, 'template', false, '', undefined, 1)).toThrow('输出模板过于复杂')
    expect(execution.formatGeneratedRows(rows, 'template', false, 'literal {}', undefined, 0)).toBe('literal {}\nliteral {}')
    expect(execution.formatGeneratedRows(rows, 'lines', false, template, undefined, 0)).toBe(rows.map((row) => row.value).join('\n'))
  })

  it('rejects excessive empty-title substitutions before starting row rendering or applying output', async () => {
    const { execution, rows, setResultRows } = useFormattingFixture()
    const repeated = Array.from({ length: 1000 }, () => ({ ...rows[0], selection: { ...rows[0].selection, item: { ...rows[0].selection.item, title: null } } }))
    const template = '{标题}'.repeat(1000)
    expect(() => execution.formatGeneratedRows(repeated, 'template', false, template, 8 * 1024 * 1024, 100_000)).toThrow('输出模板过于复杂')
    await expect(execution.applyDraftRows(repeated, { generatedAt: new Date().toISOString() }, '临时', 'template', false, template, undefined, { temporary: true, maxTextLength: 8 * 1024 * 1024, maxTemplateOperations: 100_000 })).rejects.toThrow('输出模板过于复杂')
    expect(setResultRows).not.toHaveBeenCalled()
  })
})

describe('unified quota execution', () => {
  const candidates = [
    { id: 1, groupId: 1, value: 'shared', uniqueKey: 'a', weight: 1000, tags: ['x', 'y'], item: { id: 1 } },
    { id: 2, groupId: 1, value: 'only-x', uniqueKey: 'b', weight: 1, tags: ['x'], item: { id: 2 } },
  ].map(candidate => ({ ...candidate, item: { id: candidate.id, groupId: 1, revision: 1,
    value: candidate.value, itemType: 'text' as const, title: null, weight: candidate.weight,
    enabled: true, contentHash: candidate.uniqueKey, assetCount: 0, createdAt: '', updatedAt: '' } }))

  it('sends all quotas in one request and retains the complete rule metadata', async () => {
    const { options } = generationOptions()
    options.state.randomQuotaRules = [{ scope: 'tag', value: 'x', count: 1, label: 'x' }, { scope: 'tag', value: 'y', count: 1, label: 'y' }]
    options.backend.generateServerRandomSelection = vi.fn<typeof options.backend.generateServerRandomSelection>(({ rule }) => Promise.resolve(generateRandomSelection(rule, candidates)))
    const result = await useRandomGenerationExecution(options).drawRandomSelections(2, 'overlap', {})
    expect(result.selections.map(item => item.id)).toEqual([2, 1])
    expect(options.backend.generateServerRandomSelection).toHaveBeenCalledTimes(1)
    expect(result.meta.quotas).toEqual([{ count: 1, filters: { tags: ['x'] } }, { count: 1, filters: { tags: ['y'] } }])
  })

  it('preserves single-row reroll and bounded partial refill with configured quotas', async () => {
    const { options } = generationOptions()
    options.state.randomQuotaRules = [{ scope: 'tag', value: 'x', count: 2, label: 'x' }]
    options.backend.generateServerRandomSelection = vi.fn<typeof options.backend.generateServerRandomSelection>(({ rule }) => Promise.resolve(generateRandomSelection(rule, candidates)))
    const execution = useRandomGenerationExecution(options)
    const reroll = await execution.drawRandomBatch({ count: 1, filters: {}, previous: {} })
    expect(reroll.selections).toHaveLength(1)
    expect(reroll.meta.quotas).toBeUndefined()
    const refill = await execution.drawRandomSelections(1, 'partial', {})
    expect(refill.selections).toHaveLength(1)
    expect(refill.meta.quotas).toEqual([{ count: 1, filters: { tags: ['x'] } }])
  })

  it('rejects an older server that silently ignores quotas', async () => {
    const { options } = generationOptions()
    options.state.randomQuotaRules = [{ scope: 'tag', value: 'x', count: 1, label: 'x' }]
    options.backend.generateServerRandomSelection = vi.fn<typeof options.backend.generateServerRandomSelection>(() => Promise.resolve(generateRandomSelection({ count: 1, allowRepeat: false }, candidates)))
    await expect(useRandomGenerationExecution(options).drawRandomSelections(1, 'old-server', {})).rejects.toThrow('服务端尚未应用当前配额规则')
  })
})