import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMaterialComposerActions } from './useMaterialComposerActions'
import type { ClipboardEvent } from 'react'
import type { RichClipboardResult } from '../richClipboard'
import type { AppData, ComplexMaterialDraft } from './appSupport'

const hooks = vi.hoisted(() => ({ slots: [] as Array<{ current: unknown }>, effects: [] as Array<{ dependencies: unknown[]; cleanup?: (() => void) | void } | undefined>, index: 0 }))
const convert = vi.hoisted(() => vi.fn())
vi.mock('../richClipboard', () => ({ richClipboardResultAsync: convert }))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useRef: (initial: unknown) => hooks.slots[hooks.index++] ?? (hooks.slots[hooks.index - 1] = { current: initial }),
  useEffect: () => undefined,
  useLayoutEffect: (effect: () => (() => void) | void, dependencies: unknown[]) => {
    const index = hooks.index++
    const previous = hooks.effects[index]
    if (previous && dependencies.every((value, position) => Object.is(value, previous.dependencies[position]))) return
    previous?.cleanup?.()
    hooks.effects[index] = { dependencies, cleanup: effect() }
  },
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => { resolve = accept })
  return { promise, resolve }
}

const draft = (id: string, images: File[] = []): ComplexMaterialDraft => ({ id, title: id, text: `正文${id}`, images })
function fixture(drafts = [draft('first')]) {
  type Options = Parameters<typeof useMaterialComposerActions>[0]
  const addComplexItems = vi.fn<Options['backend']['addComplexItems']>()
  const saveComplexDraftEntries = vi.fn<Options['persistence']['saveComplexDraftEntries']>()
  const options = { autoDeduplicate: false, backend: { addComplexItems },
    library: { busy: false, currentItems: [], selectedGroupId: 1, statusOk: true }, offline: {},
    persistence: { saveComplexDraftEntries, applyData: vi.fn(), runAction: async (action: () => Promise<void>) => { try { await action(); return true } catch { return false } } },
    refs: { bulkInputSnapshot: { current: '' }, bulkTextarea: { current: null }, complexImageInput: { current: null }, complexTextarea: { current: { value: '尚未加入列表的正文', focus: vi.fn() } } },
    state: { bulkInput: '', complexText: '尚未加入列表的正文', complexTitle: '尚未加入列表的标题', complexImages: [], complexDrafts: drafts, expandedComplexDraftIds: new Set(drafts.map(({ id }) => id)), complexSourceArtifact: null },
    setters: {}, ui: { focusAfterStateUpdate: vi.fn() },
  } as unknown as Options
  options.setters = new Proxy({}, { get: (_target, name: string) => {
    if (name === 'setNotice') return vi.fn()
    return (value: unknown) => {
      const key = name.slice(3, 4).toLowerCase() + name.slice(4)
      const state = options.state as unknown as Record<string, unknown>
      options.state = { ...options.state, [key]: typeof value === 'function' ? (value as (previous: unknown) => unknown)(state[key]) : value }
    }
  } }) as Options['setters']
  const useRender = () => { hooks.index = 0; return useMaterialComposerActions(options).actions }
  return { options, addComplexItems, saveComplexDraftEntries, render: useRender }
}

beforeEach(() => {
  hooks.slots = []; hooks.effects = []; hooks.index = 0; convert.mockReset()
  vi.stubGlobal('window', { requestAnimationFrame: (callback: FrameRequestCallback) => { callback(0); return 1 } })
})
afterEach(() => vi.unstubAllGlobals())

describe('复杂素材保存快照', () => {
  it('保存完成只移除已提交草稿，保留新增草稿和尚未提交的编辑区', async () => {
    const fixtureState = fixture()
    const response = deferred<Awaited<ReturnType<typeof fixtureState.addComplexItems>>>()
    fixtureState.addComplexItems.mockReturnValue(response.promise)
    const saved = fixtureState.render().saveComplexMaterials()
    fixtureState.options.state = { ...fixtureState.options.state, complexDrafts: [...fixtureState.options.state.complexDrafts, draft('new')] }
    fixtureState.render()
    response.resolve({ data: {} as AppData, message: '已保存', insertedIds: [1], insertedValues: ['正文first'] })
    await saved
    expect(fixtureState.options.state.complexDrafts.map(({ id }) => id)).toEqual(['new'])
    expect(fixtureState.options.state.complexText).toBe('尚未加入列表的正文')
    expect(fixtureState.options.state.complexTitle).toBe('尚未加入列表的标题')
  })

  it('图片导入部分受理后按提交ID移除，保留等待期间移到最前的新草稿', async () => {
    const image = new File(['image'], 'image.png', { type: 'image/png' })
    const fixtureState = fixture([draft('first', [image]), draft('second', [image])])
    const response = deferred<Awaited<ReturnType<typeof fixtureState.saveComplexDraftEntries>>>()
    fixtureState.saveComplexDraftEntries.mockReturnValue(response.promise)
    const saved = fixtureState.render().saveComplexMaterials()
    fixtureState.options.state = { ...fixtureState.options.state, complexDrafts: [draft('new'), ...fixtureState.options.state.complexDrafts.toReversed()] }
    fixtureState.render()
    response.resolve({ ok: false, savedCount: 0, queuedCount: 1 })
    await saved
    expect(fixtureState.options.state.complexDrafts.map(({ id }) => id)).toEqual(['new', 'second'])
    expect(fixtureState.options.state.complexText).toBe('尚未加入列表的正文')
  })

  it('保存旧库期间切库后，迟到回包不应用旧库数据或清除新库草稿', async () => {
    const fixtureState = fixture()
    const response = deferred<Awaited<ReturnType<typeof fixtureState.addComplexItems>>>()
    fixtureState.addComplexItems.mockReturnValue(response.promise)
    const saved = fixtureState.render().saveComplexMaterials()
    fixtureState.options.library = { ...fixtureState.options.library, selectedGroupId: 2 }
    fixtureState.options.state = { ...fixtureState.options.state, complexDrafts: [draft('new-library')] }
    fixtureState.render()
    response.resolve({ data: { activeGroupId: 1 } as AppData, message: '已保存', insertedIds: [1], insertedValues: ['正文first'] })
    await saved
    expect(fixtureState.options.persistence.applyData).not.toHaveBeenCalled()
    expect(fixtureState.options.state.complexDrafts.map(({ id }) => id)).toEqual(['new-library'])
  })

  it('保存等待期间修改同一草稿标题时保留修改后的草稿', async () => {
    const fixtureState = fixture()
    const response = deferred<Awaited<ReturnType<typeof fixtureState.addComplexItems>>>()
    fixtureState.addComplexItems.mockReturnValue(response.promise)
    const saved = fixtureState.render().saveComplexMaterials()
    fixtureState.options.state = { ...fixtureState.options.state, complexDrafts: [{ ...fixtureState.options.state.complexDrafts[0], title: '新标题' }] }
    fixtureState.render()
    response.resolve({ data: {} as AppData, message: '已保存', insertedIds: [1], insertedValues: ['正文first'] })
    await saved
    expect(fixtureState.options.state.complexDrafts[0]?.title).toBe('新标题')
    expect(fixtureState.options.state.expandedComplexDraftIds.has('first')).toBe(true)
  })

  it('后端已确认但界面刷新失败时仍移除已提交草稿，避免重试重复写入', async () => {
    const fixtureState = fixture()
    fixtureState.addComplexItems.mockResolvedValue({ data: {} as AppData, message: '已保存', insertedIds: [1], insertedValues: ['正文first'] })
    fixtureState.options.persistence.applyData = () => { throw new Error('刷新失败') }
    await fixtureState.render().saveComplexMaterials()
    expect(fixtureState.options.state.complexDrafts).toHaveLength(0)
    await fixtureState.render().saveComplexMaterials()
    expect(fixtureState.addComplexItems).toHaveBeenCalledTimes(1)
  })

  it('连续保存同一批草稿只发出一次写入', async () => {
    const fixtureState = fixture()
    const response = deferred<Awaited<ReturnType<typeof fixtureState.addComplexItems>>>()
    fixtureState.addComplexItems.mockReturnValue(response.promise)
    const actions = fixtureState.render()
    const first = actions.saveComplexMaterials(); const second = actions.saveComplexMaterials()
    response.resolve({ data: {} as AppData, message: '已保存', insertedIds: [1], insertedValues: ['正文first'] })
    await Promise.all([first, second])
    expect(fixtureState.addComplexItems).toHaveBeenCalledTimes(1)
  })

  it('关闭去重时，回包丢失后的同批重试仍沿用请求ID', async () => {
    const fixtureState = fixture()
    fixtureState.addComplexItems.mockRejectedValueOnce(new Error('回包丢失')).mockResolvedValueOnce({ data: {} as AppData, message: '已保存', insertedIds: [1], insertedValues: ['正文first'] })
    await fixtureState.render().saveComplexMaterials()
    await fixtureState.render().saveComplexMaterials()
    const firstId = fixtureState.addComplexItems.mock.calls[0][3]
    expect(firstId).toEqual(expect.any(String))
    expect(fixtureState.addComplexItems.mock.calls[1][3]).toBe(firstId)
  })

  it('等待粘贴时连续加入只生成一条草稿', async () => {
    const fixtureState = fixture([])
    const actions = fixtureState.render()
    await Promise.all([actions.addCurrentComplexDraft(), actions.addCurrentComplexDraft()])
    expect(fixtureState.options.state.complexDrafts).toHaveLength(1)
  })

  it('加入等待期间切库不会将新库正文误加入旧动作', async () => {
    const fixtureState = fixture([])
    const pending = fixtureState.render().addCurrentComplexDraft()
    fixtureState.options.library = { ...fixtureState.options.library, selectedGroupId: 2 }
    fixtureState.render()
    await pending
    expect(fixtureState.options.state.complexDrafts).toHaveLength(0)
  })

  it.each(['切库', '关闭弹窗'])('%s 后迟到bulk粘贴不重写已重置的草稿', async (change) => {
    const fixtureState = fixture([])
    fixtureState.options.library.dialogOpen = true
    const field = { value: '', selectionStart: 0, selectionEnd: 0 } as HTMLTextAreaElement
    fixtureState.options.refs.bulkTextarea.current = field
    const conversion = deferred<RichClipboardResult>()
    convert.mockReturnValueOnce(conversion.promise)
    const paste = { currentTarget: field, clipboardData: { files: [], items: [], getData: (type: string) => type === 'text/html' ? '<p>旧粘贴</p>' : '旧粘贴' }, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as ClipboardEvent<HTMLTextAreaElement>
    const pending = fixtureState.render().handleBulkMaterialPaste(paste)
    fixtureState.options.library = { ...fixtureState.options.library, ...(change === '切库' ? { selectedGroupId: 2 } : { dialogOpen: false }) }
    fixtureState.options.state = { ...fixtureState.options.state, complexText: '新草稿' }
    fixtureState.render()
    conversion.resolve({ text: '**旧粘贴**', usedHtml: true, structured: true, mathCount: 0 })
    await pending
    expect(fixtureState.options.state.complexText).toBe('新草稿')
  })

})