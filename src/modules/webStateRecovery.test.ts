import { describe, expect, it, vi } from 'vitest'
import { createComplexMaterialEditorActions } from './createComplexMaterialEditorActions'
import { useDisplayFeedbackActions as createDisplayActions } from './useDisplayFeedbackActions'
import { useHistoryActions as createHistoryActions } from './useHistoryActions'
import { createLatestSaveQueue } from './latestSaveQueue'
import { useAppBackend as createAppBackend } from './backendHooks'
import { callBackend } from '../backend'
import type { AppData, AppSettings, GenerationHistory, MaterialDetail, MaterialItem } from './appSupport'
import { buildDisplayItem } from '../displayEngine'

// 动作层测试使用可控请求，React 状态提交由 setter 记录；不依赖 DOM 或计时器。
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useCallback: (callback: unknown) => callback,
  useMemo: (factory: () => unknown) => factory(),
  useRef: (current: unknown) => ({ current }),
  useEffect: () => undefined,
}))

vi.mock('../backend', async (original) => ({
  ...await original<typeof import('../backend')>(), callBackend: vi.fn(() => Promise.resolve({ data: null })),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail })
  return { promise, resolve, reject }
}

function material(id: number): MaterialItem {
  return { id, groupId: 1, value: `正文 ${id}`, title: null, itemType: 'mixed', enabled: true,
    weight: 1, revision: 1, contentHash: null, assetCount: 0, createdAt: '', updatedAt: '' }
}

function editorFixture() {
  type Options = Parameters<typeof createComplexMaterialEditorActions>[0]
  const setters = { setComplexEditorAssets: vi.fn(), setComplexEditorEnabled: vi.fn(), setComplexEditorItem: vi.fn(),
    setComplexEditorLoading: vi.fn(), setComplexEditorNewImages: vi.fn(), setComplexEditorText: vi.fn(),
    setComplexEditorTitle: vi.fn(), setComplexEditorWeight: vi.fn(), setIsDraggingEditorImages: vi.fn(),
    setCustomFields: vi.fn(), setNotice: vi.fn(), setUploadProgress: vi.fn() }
  const request = { current: { sequence: 0, controller: null as AbortController | null } }
  const backend = { getMaterialDetail: vi.fn<Options['backend']['getMaterialDetail']>(), updateComplexItem: vi.fn() }
  const options = { backend, config: { autoDeduplicate: true }, persistence: { applyData: vi.fn(), runAction: vi.fn() },
    refs: { request, imageInput: { current: null }, textarea: { current: null } }, setters,
    state: {} } as unknown as Options
  return { options, setters, backend, create: () => createComplexMaterialEditorActions(options).actions }
}

describe('Web 状态恢复', () => {
  it('临时卡片复制保留正文且不记录观测或同步通知，普通卡片保留原有记录行为', async () => {
    const copyResult = vi.fn(() => Promise.resolve(true))
    const recordDisplayObservation = vi.fn(() => Promise.resolve())
    const options = { setters: {}, copyResult, activeResultDisplayConfig: null,
      displayBackend: { recordDisplayObservation } } as unknown as Parameters<typeof createDisplayActions>[0]
    const actions = createDisplayActions(options)
    const display = buildDisplayItem({ id: 'temporary-test', index: 0, text: '临时正文' })
    await actions.copyDisplayItem(display, { persist: false })
    expect(copyResult).toHaveBeenLastCalledWith('临时正文', { notify: false })
    expect(recordDisplayObservation).not.toHaveBeenCalled()
    await actions.copyDisplayItem(display)
    expect(copyResult).toHaveBeenLastCalledWith('临时正文')
    expect(recordDisplayObservation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ eventType: 'copy', itemKey: display.id }))
  })

  it('局部设置显式使用合并协议，原有全量保存契约保持不变', async () => {
    const backend = createAppBackend()
    await backend.saveAppSettingsPatch({ theme: 'dark' })
    expect(callBackend).toHaveBeenLastCalledWith('save_app_settings', expect.objectContaining({ settings: { theme: 'dark' }, partial: true }))
    const settings = { theme: 'light' } as AppSettings
    await backend.saveAppSettings(settings)
    expect(callBackend).toHaveBeenLastCalledWith('save_app_settings', expect.objectContaining({ settings }))
    expect(vi.mocked(callBackend).mock.calls.at(-1)?.[1]).not.toHaveProperty('partial')
  })

  it('连续修改不同设置只提交各自补丁，旧页面快照不覆盖已保存字段', async () => {
    const first = deferred<void>()
    const queue = createLatestSaveQueue<AppData>()
    let stored = { theme: 'light', resultDensity: 'standard' } as AppSettings
    const writes: Partial<AppSettings>[] = []
    const options = {
      data: { status: { ok: true }, settings: stored }, selectedGroupId: 1, settings: {}, setters: {},
      saveSettingsInOrder: (patch: Partial<AppSettings>) => queue(async () => {
        writes.push(patch)
        if (writes.length === 1) await first.promise
        stored = { ...stored, ...patch }
        return { settings: stored } as AppData
      }).then((result) => result.value), setNotice: vi.fn(),
    } as unknown as Parameters<typeof createDisplayActions>[0]
    const actions = createDisplayActions(options)
    const theme = actions.persistSettings({ theme: 'dark' })
    const density = actions.persistSettings({ resultDensity: 'compact' })
    first.resolve()
    await Promise.all([theme, density])
    expect(writes).toEqual([{ theme: 'dark' }, { resultDensity: 'compact' }])
    expect(stored).toMatchObject({ theme: 'dark', resultDensity: 'compact' })
  })

  it('旧编辑详情成功或失败均不覆盖下一次打开，跨渲染仍共享请求代次', async () => {
    for (const fail of [false, true]) {
      const fixture = editorFixture()
      const old = deferred<MaterialDetail>()
      fixture.backend.getMaterialDetail.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ item: material(2), assets: [] })
      const previousActions = fixture.create()
      const pending = previousActions.openComplexMaterialEditor(material(1))
      previousActions.closeComplexMaterialEditor()
      const nextActions = fixture.create()
      await nextActions.openComplexMaterialEditor(material(2))
      const calls = fixture.setters.setComplexEditorItem.mock.calls.length
      if (fail) old.reject(new Error('旧请求失败'))
      else old.resolve({ item: material(1), assets: [] })
      await pending
      expect(fixture.setters.setComplexEditorItem).toHaveBeenCalledTimes(calls)
      expect(fixture.setters.setComplexEditorItem).toHaveBeenLastCalledWith(material(2))
      expect(fixture.setters.setNotice).not.toHaveBeenCalled()
    }
  })

  it('关闭编辑器即取消未完成详情，迟到响应不能重新打开', async () => {
    const fixture = editorFixture()
    const response = deferred<MaterialDetail>()
    fixture.backend.getMaterialDetail.mockReturnValue(response.promise)
    const actions = fixture.create()
    const pending = actions.openComplexMaterialEditor(material(1))
    actions.closeComplexMaterialEditor()
    response.resolve({ item: material(1), assets: [] })
    await pending
    expect(fixture.setters.setComplexEditorItem).toHaveBeenLastCalledWith(null)
    expect(fixture.backend.getMaterialDetail.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })

  it('应用历史规则恢复全部筛选和配额，旧记录缺字段时清空当前约束', async () => {
    const setters = new Proxy<Record<string, ReturnType<typeof vi.fn>>>({}, { get(target, key: string) { return target[key] ??= vi.fn() } })
    const options = { setters, state: { currentItems: [], data: { groups: [{ id: 1, categoryId: null }], categories: [] },
      selectedGroupId: 1, outputTemplate: '' }, restoreMaterialSectionHistoryRule: () => Promise.resolve(false),
      persistSettings: vi.fn(), setNotice: vi.fn(), updateActiveWorkspaceModule: vi.fn(), selectGroup: () => Promise.resolve(true),
    } as unknown as Parameters<typeof createHistoryActions>[0]
    const actions = createHistoryActions(options)
    const rule = { randomTagFilter: '复习', randomTypeFilter: 'text', randomTagQuotaText: '复习=2',
      randomTypeQuotaText: 'text=2', randomCustomFieldFilterText: '难度=高', randomCustomFieldQuotaText: '难度=高:2',
      randomGroupQuotas: { 1: 2 }, recentHistoryExcludeCount: 4 }
    await actions.applyHistoryRule({ groupId: 1, allowRepeat: true, includeIndex: true, outputFormat: 'json', ruleSnapshot: rule } as unknown as GenerationHistory)
    expect(options.persistSettings).toHaveBeenLastCalledWith(expect.objectContaining({
      defaultAllowRepeat: true, includeIndex: true, defaultOutputFormat: 'json', defaultGroupId: 1,
    }))
    for (const [field, value] of Object.entries(rule)) {
      const setter = field === 'randomGroupQuotas' ? 'setGroupQuotas' : `set${field[0].toUpperCase()}${field.slice(1)}`
      expect(setters[setter]).toHaveBeenLastCalledWith(value)
    }
    await actions.applyHistoryRule({ groupId: 1 } as GenerationHistory)
    expect(setters.setGroupQuotas).toHaveBeenLastCalledWith({})
    expect(setters.setRecentHistoryExcludeCount).toHaveBeenLastCalledWith(0)
    expect(setters.setRandomTagFilter).toHaveBeenLastCalledWith('')
    expect(setters.setRandomCustomFieldQuotaText).toHaveBeenLastCalledWith('')
    await actions.applyHistoryRule({ groupId: 1, ruleSnapshot: { randomTypeFilter: 'future-type' } } as unknown as GenerationHistory)
    expect(options.setNotice).toHaveBeenLastCalledWith(expect.stringContaining('不支持'))
  })
})