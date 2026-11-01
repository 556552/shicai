import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
import { useImportSessionController as createController } from './useImportSessionController'
import { importSessionWithFallbackItems } from './importTaskSupport'
import type { ImportTaskSession } from './importTypes'

// 用可控请求驱动真实控制器；保留跨渲染 ref、effect 清理和卸载语义，不依赖 DOM。
const hooks = vi.hoisted(() => ({
  refs: [] as { current: unknown }[], refIndex: 0, effectIndex: 0,
  effects: [] as { dependencies?: readonly unknown[]; cleanup?: () => void }[],
  pending: [] as (() => void)[],
}))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useCallback: (callback: unknown) => callback,
  useMemo: (factory: () => unknown) => factory(),
  useRef: (current: unknown) => hooks.refs[hooks.refIndex++] ??= { current },
  useEffect: (effect: () => void | (() => void), dependencies?: readonly unknown[]) => {
    const index = hooks.effectIndex++
    const previous = hooks.effects[index]
    if (previous && dependencies?.length === previous.dependencies?.length
      && dependencies?.every((value, i) => Object.is(value, previous.dependencies?.[i]))) return
    hooks.pending.push(() => {
      previous?.cleanup?.()
      hooks.effects[index] = { dependencies, cleanup: effect() || undefined }
    })
  },
}))
vi.mock('./useServerChangeRefresh', () => ({ IMPORT_CHANGE_RESOURCES: ['imports'], useServerChangeRefresh: () => undefined }))
vi.mock('../backend', async (original) => ({
  ...await original<typeof import('../backend')>(), downloadTextFileFromBrowser: vi.fn(),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail })
  return { promise, resolve, reject }
}

function session(id = 1, savedCount = 0, partial = false): ImportTaskSession {
  return {
    id, status: savedCount === 25 ? 'completed' : 'running', totalCount: 25, savedCount,
    failedCount: 0, skippedCount: 0, updatedAt: `2026-11-01 12:00:${String(savedCount).padStart(2, '0')}`,
    itemsPartial: partial, sourceFileName: `${id}.txt`,
    items: Array.from({ length: partial ? 24 : 25 }, (_, index) => ({
      id: index + 1, status: index < savedCount ? 'saved' : 'draft', textPreview: `条目 ${index + 1}`, sourceMeta: null,
    })),
  } as ImportTaskSession
}

function fixture(initialReport: ImportTaskSession | null = null) {
  type Options = Parameters<typeof createController>[0]
  const backend = {
    listImportSessions: vi.fn<Options['backend']['listImportSessions']>(),
    loadImportSessionDetail: vi.fn<Options['backend']['loadImportSessionDetail']>(),
  }
  const state: Options['state'] = {
    cleanupScope: 'finished', reportFilter: 'all', reportSearch: '', reportSession: initialReport,
    sessions: [], taskSearch: '', tasksSheetOpen: true,
    setSessions: vi.fn((action: SetStateAction<ImportTaskSession[]>) => {
      state.sessions = typeof action === 'function' ? action(state.sessions) : action
    }),
    setReportSession: vi.fn((action: SetStateAction<ImportTaskSession | null>) => {
      state.reportSession = typeof action === 'function' ? action(state.reportSession) : action
    }),
  }
  const options = { state, backend, statusOk: true, documentImportOpen: false, setNotice: vi.fn(),
    applyData: vi.fn(), requestConfirm: vi.fn(), runAction: vi.fn() } as unknown as Options
  const render = (search = state.taskSearch) => {
    state.taskSearch = search
    hooks.refIndex = 0; hooks.effectIndex = 0
    const controller = createController(options)
    hooks.pending.splice(0).forEach((effect) => effect())
    return controller
  }
  return { backend, state, options, render }
}

beforeEach(() => {
  hooks.refs.length = 0; hooks.effects.length = 0; hooks.pending.length = 0
  vi.mocked(downloadTextFileFromBrowser).mockClear()
  vi.stubGlobal('window', { setTimeout: vi.fn(() => 1), clearTimeout: vi.fn() })
})
afterEach(() => {
  hooks.effects.forEach((effect) => effect.cleanup?.())
  vi.unstubAllGlobals()
})

describe('导入任务响应与报告恢复', () => {
  it('新进度只展示当前预览，不把旧完整明细标为最新', () => {
    const merged = importSessionWithFallbackItems(session(1, 25, true), session())
    expect(merged.itemsPartial).toBe(true)
    expect(merged.items).toHaveLength(24)
    expect(merged.items.every((item) => item.status === 'saved')).toBe(true)
  })

  it('摘要未变时复用已加载的完整报告，局部旧明细仍保持局部标记', () => {
    const full = session()
    expect(importSessionWithFallbackItems(session(1, 0, true), full).items).toBe(full.items)
    const partial = { ...full, itemsPartial: true }
    expect(importSessionWithFallbackItems(session(1, 0, true), partial).itemsPartial).toBe(true)
  })

  it('大任务进度变化补读完整报告，相同进度后续刷新不重复补读', async () => {
    const f = fixture(session())
    f.backend.listImportSessions.mockResolvedValue([session(1, 25, true)])
    f.backend.loadImportSessionDetail.mockResolvedValue(session(1, 25))
    await f.render().refreshSessions()
    expect(f.state.reportSession?.items).toHaveLength(25)
    expect(f.state.reportSession?.items.every((item) => item.status === 'saved')).toBe(true)
    await f.render().refreshSessions()
    expect(f.backend.loadImportSessionDetail).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('忽略旧搜索迟到的%s失败响应', async (fail) => {
    const f = fixture()
    const old = deferred<ImportTaskSession[]>()
    f.backend.listImportSessions.mockReturnValueOnce(old.promise).mockResolvedValueOnce([session(2)])
    const pending = f.render('alpha').refreshSessions()
    await f.render('beta').refreshSessions()
    if (fail) old.reject(new Error('旧搜索失败'))
    else old.resolve([session(1)])
    await pending
    expect(f.state.sessions.map((item) => item.id)).toEqual([2])
    expect(f.options.setNotice).not.toHaveBeenCalled()
  })

  it('切换搜索但新请求尚未发出时，也不应用旧搜索结果', async () => {
    const f = fixture()
    const old = deferred<ImportTaskSession[]>()
    f.backend.listImportSessions.mockReturnValue(old.promise)
    const pending = f.render('alpha').refreshSessions()
    f.render('beta')
    old.resolve([session(1)])
    await pending
    expect(f.state.setSessions).not.toHaveBeenCalled()
  })

  it('卸载后不再写入列表或显示请求失败', async () => {
    const f = fixture()
    const old = deferred<ImportTaskSession[]>()
    f.backend.listImportSessions.mockReturnValue(old.promise)
    const pending = f.render().refreshSessions()
    hooks.effects.forEach((effect) => effect.cleanup?.())
    old.resolve([session(1)])
    await pending
    expect(f.state.setSessions).not.toHaveBeenCalled()
    expect(f.options.setNotice).not.toHaveBeenCalled()
  })

  it('明细读取串行且只补读最新报告，旧报告不能覆盖新选择', async () => {
    const f = fixture()
    const old = deferred<ImportTaskSession>()
    f.backend.loadImportSessionDetail.mockReturnValueOnce(old.promise).mockResolvedValue(session(3, 25))
    const controller = f.render()
    const first = controller.openSessionReport(session(1, 0, true))
    await Promise.resolve()
    const second = controller.openSessionReport(session(2, 0, true))
    const third = controller.openSessionReport(session(3, 25, true))
    await Promise.resolve()
    expect(f.backend.loadImportSessionDetail).toHaveBeenCalledTimes(1)
    old.resolve(session(1, 25))
    await Promise.all([first, second, third])
    expect(f.backend.loadImportSessionDetail.mock.calls.map(([id]) => id)).toEqual([1, 3])
    expect(f.state.reportSession?.id).toBe(3)
    expect(f.state.reportSession?.items).toHaveLength(25)
  })

  it('关闭报告后迟到的明细不会重新打开报告', async () => {
    const f = fixture()
    const result = deferred<ImportTaskSession>()
    f.backend.loadImportSessionDetail.mockReturnValue(result.promise)
    const pending = f.render().openSessionReport(session(1, 0, true))
    await Promise.resolve()
    f.state.reportSession = null
    f.render()
    result.resolve(session(1, 25))
    await pending
    expect(f.state.reportSession).toBeNull()
  })

  it('报告读取失败保留当前预览，下一次刷新可以恢复完整明细', async () => {
    const f = fixture(session())
    f.backend.listImportSessions.mockResolvedValue([session(1, 25, true)])
    f.backend.loadImportSessionDetail.mockRejectedValueOnce(new Error('连接断开')).mockResolvedValueOnce(session(1, 25))
    await f.render().refreshSessions()
    expect(f.state.reportSession?.itemsPartial).toBe(true)
    expect(f.options.setNotice).toHaveBeenCalledWith(expect.stringContaining('完整明细加载失败'))
    await f.render().refreshSessions()
    expect(f.state.reportSession?.itemsPartial).toBe(false)
    expect(f.state.reportSession?.items).toHaveLength(25)
  })

  it('慢报告期间多次刷新只补读最新进度，旧明细不能倒退新汇总', async () => {
    const f = fixture(session())
    const old = deferred<ImportTaskSession>()
    f.backend.listImportSessions.mockResolvedValueOnce([session(1, 1, true)])
      .mockResolvedValueOnce([session(1, 2, true)]).mockResolvedValueOnce([session(1, 25, true)])
    f.backend.loadImportSessionDetail.mockReturnValueOnce(old.promise).mockResolvedValueOnce(session(1, 25))
    const first = f.render().refreshSessions()
    await Promise.resolve(); await Promise.resolve()
    const second = f.render().refreshSessions()
    await Promise.resolve()
    const third = f.render().refreshSessions()
    await Promise.resolve()
    expect(f.state.reportSession?.savedCount).toBe(25)
    expect(f.backend.loadImportSessionDetail).toHaveBeenCalledTimes(1)
    old.resolve(session(1, 1))
    await Promise.all([first, second, third])
    expect(f.backend.loadImportSessionDetail).toHaveBeenCalledTimes(2)
    expect(f.state.reportSession?.savedCount).toBe(25)
    expect(f.state.reportSession?.items.every((item) => item.status === 'saved')).toBe(true)
  })

  it('明细未加载完整时不导出截断报告，完整报告仍允许按筛选导出CSV', () => {
    const f = fixture()
    const controller = f.render()
    controller.exportSessionReport(session(1, 25, true), 'json')
    controller.exportSessionReport(session(1, 25, true), 'csv')
    expect(downloadTextFileFromBrowser).not.toHaveBeenCalled()
    expect(f.options.setNotice).toHaveBeenCalledWith(expect.stringContaining('完整明细尚未加载'))
    const full = session(1, 25)
    controller.exportSessionReport(full, 'csv', full.items.slice(0, 1))
    expect(downloadTextFileFromBrowser).toHaveBeenCalledOnce()
    const csv = vi.mocked(downloadTextFileFromBrowser).mock.calls[0][1]
    expect(csv).toContain('条目 1')
    expect(csv).not.toContain('条目 2')
  })

  it('同一秒计数未变但预览状态互换时，仍补读最新完整报告', async () => {
    const before = session(1, 1)
    before.failedCount = 1
    before.items[1].status = 'failed'
    const after = { ...before, items: before.items.map((item, index) => ({
      ...item, status: index === 0 ? 'failed' as const : index === 1 ? 'saved' as const : item.status,
    })) }
    const preview = { ...after, items: after.items.slice(0, 24), itemsPartial: true }
    const f = fixture(before)
    f.backend.listImportSessions.mockResolvedValue([preview])
    f.backend.loadImportSessionDetail.mockResolvedValue(after)
    await f.render().refreshSessions()
    expect(f.backend.loadImportSessionDetail).toHaveBeenCalledOnce()
    expect(f.state.reportSession?.items).toEqual(after.items)
    await f.render().refreshSessions()
    expect(f.backend.loadImportSessionDetail).toHaveBeenCalledOnce()
  })
})