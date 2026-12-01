import { describe, expect, it, vi } from 'vitest'
import { buildImportPreviewRows } from '../importPreview'
import { loadMaterialImportMatches } from './materialImportMatches'
import type { QuoteItem, QuotePage } from './appSupport'
import { createImportPreviewActions, loadQuoteImportEntries } from './createImportPreviewActions'

function quote(id: number): QuoteItem {
  return {
    id,
    revision: 1,
    groupId: 7,
    value: `语录 ${id}`,
    tags: [],
    enabled: true,
    weight: 1,
    pinned: false,
    clickCount: 0,
    lastClickedAt: null,
    createdAt: '',
    updatedAt: '',
  }
}

function page(items: QuoteItem[], options: Partial<QuotePage> = {}): QuotePage {
  return {
    items,
    total: 4_001,
    limit: 2_000,
    offset: 0,
    hasMore: false,
    groupTotal: 4_001,
    enabledCount: 4_001,
    totalWeight: 4_001,
    pinnedCount: 0,
    tags: [],
    ...options,
  }
}

describe('quote import preview pagination', () => {
  it('loads every quote with a stable cursor instead of trusting the AppData prefix', async () => {
    const first = Array.from({ length: 2_000 }, (_, index) => quote(index + 1))
    const second = Array.from({ length: 2_000 }, (_, index) => quote(index + 2_001))
    const loadPage = vi.fn()
      .mockResolvedValueOnce(page(first, { hasMore: true, nextCursor: 'page-2' }))
      .mockResolvedValueOnce(page(second, { hasMore: true, nextCursor: 'page-3', offset: 2_000 }))
      .mockResolvedValueOnce(page([quote(4_001)], { offset: 4_000 }))

    const result = await loadQuoteImportEntries(loadPage, 7)

    expect(result).toHaveLength(4_001)
    expect(result.at(-1)?.id).toBe(4_001)
    expect(loadPage).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: 'page-2', offset: 2_000 }))
    expect(loadPage).toHaveBeenNthCalledWith(3, expect.objectContaining({ cursor: 'page-3', offset: 4_000 }))
  })

  it('rejects duplicate pages so a broken backend cannot silently produce an incomplete preview', async () => {
    const loadPage = vi.fn()
      .mockResolvedValueOnce(page([quote(1)], { hasMore: true, nextCursor: 'repeat' }))
      .mockResolvedValueOnce(page([quote(1)], { hasMore: true, nextCursor: 'repeat', offset: 1 }))

    await expect(loadQuoteImportEntries(loadPage, 7)).rejects.toThrow('分页响应无效')
  })

  it('rejects quotes without a usable revision before building an unsafe update preview', async () => {
    const loadPage = vi.fn().mockResolvedValue(page([{ ...quote(1), revision: 0 }]))

    await expect(loadQuoteImportEntries(loadPage, 7)).rejects.toThrow('分页响应无效')
  })

  it('rejects a cursor cycle even when each page contains new quote ids', async () => {
    const loadPage = vi.fn()
      .mockResolvedValueOnce(page([quote(1)], { hasMore: true, nextCursor: 'a' }))
      .mockResolvedValueOnce(page([quote(2)], { hasMore: true, nextCursor: 'b', offset: 1 }))
      .mockResolvedValueOnce(page([quote(3)], { hasMore: true, nextCursor: 'a', offset: 2 }))

    await expect(loadQuoteImportEntries(loadPage, 7)).rejects.toThrow('游标重复')
  })

  it('rejects oversized totals and accumulated content before collecting the library', async () => {
    const oversizedTotal = vi.fn().mockResolvedValue(page([quote(1)]))
    await expect(loadQuoteImportEntries(oversizedTotal, 7, { maxEntries: 4_000 }))
      .rejects.toThrow('条目超过上限')
    expect(oversizedTotal).toHaveBeenCalledTimes(1)

    const oversizedText = vi.fn().mockResolvedValue(page([
      { ...quote(1), value: '四个汉字' },
    ], { total: 1, groupTotal: 1 }))
    await expect(loadQuoteImportEntries(oversizedText, 7, { maxTextBytes: 11 }))
      .rejects.toThrow('文本超过上限')
  })

  it('updates an existing quote outside the AppData prefix with its revision snapshot', async () => {
    const updateQuote = vi.fn().mockResolvedValue({ message: '语录已更新' })
    const latestData = { marker: 'latest' }
    const loadAppData = vi.fn().mockResolvedValue(latestData)
    const applyData = vi.fn()
    const setPreview = vi.fn()
    const actions = createImportPreviewActions({
      backend: {
        app: { loadAppData },
        file: { importTextFile: vi.fn() },
        material: { addItems: vi.fn(), updateItem: vi.fn() },
        quote: { addQuoteItems: vi.fn(), loadQuotePage: vi.fn(), updateQuote },
      },
      navigation: { openDocumentImport: vi.fn() },
      runtime: {
        applyData,
        browserMode: true,
        runAction: async (action: () => Promise<void>) => {
          await action()
          return true
        },
        setNotice: vi.fn(),
      },
      selection: {
        currentItems: [],
        quoteItemsForGroup: [],
        selectedGroupId: 3,
        selectedQuoteGroupId: 7,
      },
      setters: { setPreview },
      state: {
        preview: {
          target: 'quotes',
          fileName: 'quotes.txt',
          strategy: 'merge',
          rows: [{
            value: '完整语录 #新标签',
            status: 'existing',
            existingId: 4_001,
            existingValue: '完整语录',
            existingTags: ['旧标签'],
            existingEnabled: false,
            existingWeight: 2.5,
            existingPinned: true,
            existingRevision: 9,
            tags: ['新标签'],
          }],
        },
      },
    } as never).actions

    await actions.confirmImportPreview()

    expect(updateQuote).toHaveBeenCalledWith(
      4_001,
      '完整语录 #新标签',
      false,
      2.5,
      true,
      3,
      9,
      expect.any(String),
      ['旧标签', '新标签'],
    )
    expect(loadAppData).toHaveBeenCalledWith(3)
    expect(applyData).toHaveBeenCalledWith(latestData)
    expect(setPreview).toHaveBeenCalledWith(null)
  })

  it.each(['merge', 'replace'] as const)('combines repeated quote updates in file order for %s before writing', async (strategy) => {
    const existing = { ...quote(42), value: '甲 #旧', tags: ['旧'], revision: 9 }
    const rows = buildImportPreviewRows([
      { value: '甲 #新', tags: ['新'], enabled: false, weight: 3, pinned: true },
      { value: '甲 #另', tags: ['另'], weight: 7 },
      '乙',
    ], [existing])
    let revision = existing.revision
    const updateQuote = vi.fn((...args: unknown[]) => {
      // 模拟服务端 CAS；同一预览版本不能写两次，防止仅靠降低并发掩盖冲突。
      if (args[6] !== revision) throw new Error('语录版本冲突')
      revision += 1
      return Promise.resolve({ message: '语录已更新' })
    })
    const addQuoteItems = vi.fn().mockResolvedValue({ message: '已新增 1 条语录', insertedValues: ['乙'] })
    const setNotice = vi.fn()
    const { actions } = createImportPreviewActions({
      backend: {
        app: { loadAppData: vi.fn().mockResolvedValue({}) },
        quote: { updateQuote, addQuoteItems },
      },
      runtime: { applyData: vi.fn(), setNotice, runAction: (action: () => Promise<void>) => action() },
      selection: { selectedGroupId: 3, selectedQuoteGroupId: 7, quoteItemsForGroup: [] },
      setters: { setPreview: vi.fn() },
      state: { preview: { target: 'quotes', groupId: 7, fileName: 'quotes.json', rows, strategy } },
    } as never)

    await actions.confirmImportPreview()

    expect(updateQuote).toHaveBeenCalledExactlyOnceWith(
      42, strategy === 'merge' ? '甲 #旧 #新 #另' : '甲 #另', false, 7, true, 3, 9,
      expect.any(String), strategy === 'merge' ? ['旧', '新', '另'] : ['另'],
    )
    expect(addQuoteItems).toHaveBeenCalledExactlyOnceWith(7, [{ value: '乙', enabled: true, weight: 1, pinned: false }], true, 3, expect.any(String))
    expect(setNotice).toHaveBeenCalledWith('导入完成：新增 1 条，更新 1 条')
  })

  it('writes new quote rows through the structured contract without losing archive metadata', async () => {
    const data = { quoteGroups: [], quoteItems: [] }
    const addQuoteItems = vi.fn().mockResolvedValue({
      message: '已新增 1 条语录',
      insertedIds: [11],
      insertedValues: ['第一行\n第二行'],
      data,
    })
    const setNotice = vi.fn()
    const setPreview = vi.fn()
    const actions = createImportPreviewActions({
      backend: {
        app: { loadAppData: vi.fn() },
        file: { importTextFile: vi.fn() },
        material: { addItems: vi.fn(), updateItem: vi.fn() },
        quote: { addQuoteItems, loadQuotePage: vi.fn(), updateQuote: vi.fn() },
      },
      navigation: { openDocumentImport: vi.fn() },
      runtime: {
        applyData: vi.fn(),
        browserMode: true,
        runAction: async (action: () => Promise<void>) => {
          await action()
          return true
        },
        setNotice,
      },
      selection: {
        currentItems: [],
        quoteItemsForGroup: [],
        selectedGroupId: 3,
        selectedQuoteGroupId: 7,
      },
      setters: { setPreview },
      state: {
        preview: {
          target: 'quotes',
          fileName: 'quotes.json',
          strategy: 'skip',
          rows: [{
            value: '第一行\n第二行',
            tags: ['完整'],
            enabled: false,
            weight: 0,
            pinned: true,
            status: 'new',
          }],
        },
      },
    } as never).actions

    await actions.confirmImportPreview()

    expect(addQuoteItems).toHaveBeenCalledWith(7, [{
      value: '第一行\n第二行',
      tags: ['完整'],
      enabled: false,
      weight: 0,
      pinned: true,
    }], true, 3, expect.any(String))
    expect(setNotice).toHaveBeenCalledWith('已新增 1 条语录')
    expect(setPreview).toHaveBeenCalledWith(null)
  })

  it('writes more than one thousand new quotes in bounded batches with distinct request ids', async () => {
    const data = { quoteGroups: [], quoteItems: [] }
    const addQuoteItems = vi.fn((...args: [
      groupId: number,
      items: Array<{ value: string }>,
      refresh?: boolean,
      selectedGroupId?: number,
      requestId?: string,
    ]) => {
      const items = args[1]
      return Promise.resolve({
        message: `已新增 ${items.length} 条语录`,
        insertedIds: items.map((_, index) => index + 1),
        insertedValues: items.map((item) => item.value),
        data,
      })
    })
    const setNotice = vi.fn()
    const actions = createImportPreviewActions({
      backend: {
        app: { loadAppData: vi.fn() },
        file: { importTextFile: vi.fn() },
        material: { addItems: vi.fn(), updateItem: vi.fn() },
        quote: { addQuoteItems, loadQuotePage: vi.fn(), updateQuote: vi.fn() },
      },
      navigation: { openDocumentImport: vi.fn() },
      runtime: {
        applyData: vi.fn(),
        browserMode: true,
        runAction: async (action: () => Promise<void>) => {
          await action()
          return true
        },
        setNotice,
      },
      selection: {
        currentItems: [],
        quoteItemsForGroup: [],
        selectedGroupId: 3,
        selectedQuoteGroupId: 7,
      },
      setters: { setPreview: vi.fn() },
      state: {
        preview: {
          target: 'quotes',
          fileName: 'quotes.json',
          strategy: 'skip',
          rows: Array.from({ length: 1_001 }, (_, index) => ({
            value: `语录 ${index + 1}`,
            status: 'new' as const,
          })),
        },
      },
    } as never).actions

    await actions.confirmImportPreview()

    expect(addQuoteItems).toHaveBeenCalledTimes(2)
    expect(addQuoteItems.mock.calls[0]?.[1]).toHaveLength(1_000)
    expect(addQuoteItems.mock.calls[1]?.[1]).toHaveLength(1)
    const requestIds = addQuoteItems.mock.calls.map((call) => call[4])
    expect(requestIds.every((requestId) => typeof requestId === 'string' && requestId.length > 0)).toBe(true)
    expect(new Set(requestIds).size).toBe(2)
    expect(setNotice).toHaveBeenCalledWith('已新增 1001 条语录')
  })

  it('reloads AppData and closes the stale preview after a later quote batch fails', async () => {
    const staleData = { marker: 'first-batch' }
    const latestData = { marker: 'server-final-state' }
    const addQuoteItems = vi.fn()
      .mockResolvedValueOnce({
        message: '已新增 1000 条语录',
        insertedValues: Array.from({ length: 1_000 }, (_, index) => `语录 ${index + 1}`),
        data: staleData,
      })
      .mockRejectedValueOnce(new Error('第二批失败'))
    const loadAppData = vi.fn().mockResolvedValue(latestData)
    const applyData = vi.fn()
    const setPreview = vi.fn()
    const actions = createImportPreviewActions({
      backend: {
        app: { loadAppData },
        file: { importTextFile: vi.fn() },
        material: { addItems: vi.fn(), updateItem: vi.fn() },
        quote: { addQuoteItems, loadQuotePage: vi.fn(), updateQuote: vi.fn() },
      },
      navigation: { openDocumentImport: vi.fn() },
      runtime: {
        applyData,
        browserMode: true,
        runAction: async (action: () => Promise<void>) => {
          await action()
          return true
        },
        setNotice: vi.fn(),
      },
      selection: {
        currentItems: [],
        quoteItemsForGroup: [],
        selectedGroupId: 3,
        selectedQuoteGroupId: 7,
      },
      setters: { setPreview },
      state: {
        preview: {
          target: 'quotes',
          fileName: 'quotes.json',
          strategy: 'skip',
          rows: Array.from({ length: 1_001 }, (_, index) => ({
            value: `语录 ${index + 1}`,
            status: 'new' as const,
          })),
        },
      },
    } as never).actions

    await expect(actions.confirmImportPreview()).rejects.toThrow('第二批失败')

    expect(addQuoteItems).toHaveBeenCalledTimes(2)
    expect(loadAppData).toHaveBeenCalledWith(3)
    expect(applyData).toHaveBeenCalledWith(latestData)
    expect(setPreview).toHaveBeenCalledWith(null)
  })
})

it('matches a disabled material beyond the first page and reports actual insertions', async () => {
  const existing = { id: 23, groupId: 3, revision: 4, itemType: 'text', value: '甲 #旧', weight: 2, enabled: false }
  const loadPage = vi.fn()
    .mockResolvedValueOnce({ items: [{ ...existing, id: 22, value: '其他' }], nextCursor: 'next' })
    .mockResolvedValueOnce({ items: [existing], nextCursor: null })
  const values = ['甲 #新', '甲 #另', '乙']
  const matches = await loadMaterialImportMatches(loadPage, 3, values)
  expect(loadPage).toHaveBeenLastCalledWith([3], true, 'next')
  const rows = buildImportPreviewRows(values, matches)
  expect(rows.map((row) => row.status)).toEqual(['existing', 'existing', 'new'])
  const updateItem = vi.fn().mockResolvedValue({ message: '已更新' })
  const addItems = vi.fn().mockResolvedValue({ insertedValues: [], data: {}, message: '重复内容已跳过' })
  const setNotice = vi.fn()
  const { actions } = createImportPreviewActions({
    backend: { material: { updateItem, addItems }, app: { loadAppData: vi.fn() } },
    runtime: { applyData: vi.fn(), setNotice, runAction: (action: () => Promise<void>) => action() },
    selection: { selectedGroupId: 3 }, setters: { setPreview: vi.fn() },
    state: { preview: { target: 'materials', groupId: 3, rows, strategy: 'merge' } },
  } as never)
  await actions.confirmImportPreview()
  expect(updateItem).toHaveBeenCalledExactlyOnceWith(23, '甲 #旧 #新 #另', false, 2, 4)
  expect(setNotice).toHaveBeenCalledWith('导入完成：新增 0 条，更新 1 条')
})
