import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { useHistoryActions } from './useHistoryActions'
import { historySourceName, type GenerationHistory } from './appSupport'
import { collectHistoryExport } from './historyExport'

type Options = Parameters<typeof useHistoryActions>[0]
function fixture(count: number, read: (id: number, options?: { signal?: AbortSignal }) => Promise<string>) {
  const entries = Array.from({ length: count }, (_, i) => ({ id: i + 1, groupName: `组${i}`, createdAt: `date-${i}`, countRequested: 1, allowRepeat: false, outputFormat: 'lines' })) as GenerationHistory[]
  const exported = vi.fn(() => Promise.resolve('history.txt'))
  const notice = vi.fn()
  const options = { backend: { loadHistoryResult: read }, state: { selectedHistory: entries, browserMode: false }, setters: {}, runAction: async (action: () => Promise<void>) => { await action(); return true }, setNotice: notice, exportTextFile: exported } as unknown as Options
  let actions: ReturnType<typeof useHistoryActions>
  function Harness() { actions = useHistoryActions(options); return null }
  renderToStaticMarkup(createElement(Harness))
  return { actions: actions!, entries, exported, notice }
}

describe('有界历史导出', () => {
  it('有界并发且完成乱序时正文/标题/分隔符仍逐字等价', async () => {
    let active = 0, peak = 0
    const test = fixture(24, async (id) => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, id % 3 + 1)); active--; return `正文${id}\n\n尾部` })
    await test.actions.exportFilteredHistory()
    expect(peak).toBeLessThanOrEqual(4)
    const expected = test.entries.map((entry) => [`# ${historySourceName(entry)} · ${entry.createdAt}`, `数量：${entry.countRequested} · ${entry.allowRepeat ? '允许重复' : '不重复'} · 格式：${entry.outputFormat}`, '', `正文${entry.id}\n\n尾部`].join('\n')).join('\n\n---\n\n')
    expect(test.exported).toHaveBeenCalledWith(expect.any(String), expected)
  })
  it('再次导出取消当前请求，停止派发并且不输出半份文件', async () => {
    let calls = 0, aborted = 0
    const test = fixture(24, (_id, options) => new Promise((resolve, reject) => {
      calls++
      const timer = setTimeout(() => resolve('正文'), 30)
      options?.signal?.addEventListener('abort', () => { clearTimeout(timer); aborted++; reject(new DOMException('已取消', 'AbortError')) }, { once: true })
    }))
    const first = test.actions.exportFilteredHistory()
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { interval: 1 })
    await test.actions.exportFilteredHistory()
    await first
    expect(calls).toBeLessThanOrEqual(4)
    expect(aborted).toBeGreaterThan(0)
    expect(test.exported).not.toHaveBeenCalled()
    expect(test.notice).toHaveBeenCalledWith('已取消历史导出')
  })
})

describe('历史导出字节预算与失败传播', () => {
  const entries = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, countRequested: 1, outputFormat: 'lines' })) as GenerationHistory[]
  it('按 UTF-8 完整输出字节计量，临界值相等可导出而少一字节明确失败', async () => {
    const read = () => Promise.resolve('中文😀'.repeat(20))
    const expected = await collectHistoryExport(entries, read)
    const bytes = new TextEncoder().encode(expected).byteLength
    expect(await collectHistoryExport(entries, read, { maxBytes: bytes })).toBe(expected)
    await expect(collectHistoryExport(entries, read, { maxBytes: bytes - 1 })).rejects.toThrow('原历史内容未改变')
  })
  it('单份超限时停止后续派发，不截断一条正文', async () => {
    const read = vi.fn(() => Promise.resolve('中'.repeat(1000)))
    await expect(collectHistoryExport(entries, read, { concurrency: 1, maxBytes: 100 })).rejects.toThrow('超过')
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('读取失败停止后续任务并保留原始异常，已取消任务不发请求', async () => {
    const error = new Error('读取失败')
    const read = vi.fn(() => Promise.reject(error))
    await expect(collectHistoryExport(entries, read, { concurrency: 1 })).rejects.toBe(error)
    expect(read).toHaveBeenCalledTimes(1)
    const controller = new AbortController(); controller.abort()
    read.mockClear()
    await expect(collectHistoryExport(entries, read, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(read).not.toHaveBeenCalled()
  })
})