import { describe, expect, it, vi } from 'vitest'
import type { MaterialDetail } from './modules/appSupport'
import { DEFAULT_QUOTE_WORKSPACE_STATE, DEFAULT_RESULT_DRAFT_STATE, resultDraftStateReducer, hydrateResultDraftMedia, normalizedFilterText, type ResultDraftRow } from './modules/appStateHelpers'

it('opens the quote manager with recently added ordering by default', () => {
  expect(DEFAULT_QUOTE_WORKSPACE_STATE.quoteSortMode).toBe('created_desc')
})

function mediaRow() {
  return {
    key: 'row-1',
    locked: false,
    value: '更新后的正文',
    selection: {
      id: 1,
      groupId: 1,
      uniqueKey: 'item-1',
      value: '原始正文',
      weight: 1,
      baseWeight: 1,
      effectiveWeight: 1,
      fairnessMultiplier: 1,
      item: {
        id: 1,
        groupId: 1,
        itemType: 'text',
        title: '标题',
        value: '原始正文',
        enabled: true,
        weight: 1,
        contentHash: null,
        assetCount: 1,
        createdAt: '',
        updatedAt: '',
      },
    },
  } as ResultDraftRow
}

describe('result draft media hydration', () => {
  it('ignores structured and symbol filter values', () => {
    expect(normalizedFilterText('#标签')).toBe('标签')
    expect(normalizedFilterText({ tag: '异常' })).toBe('')
    expect(normalizedFilterText(Symbol('异常'))).toBe('')
  })

  it('reuses inline media once for repeated selections while preserving edited text', async () => {
    const asset = { id: 42, itemId: 1, fileName: '图.png', mimeType: 'image/png', fileSize: 64, sortOrder: 0, dataUrl: null }
    const row = mediaRow()
    row.selection.resultAssets = [asset]
    const loadMaterialDetail = vi.fn()
    const result = await hydrateResultDraftMedia({ loadMaterialDetail, meta: {}, rows: [row, { ...row, selection: { ...row.selection, resultAssets: [] } }], statusOk: true })
    expect(loadMaterialDetail).not.toHaveBeenCalled()
    expect(result.assets).toEqual([asset])
    expect(result.payload.sequence).toEqual([1, 1])
    expect(result.payload.items['1']).toMatchObject({ text: row.value, assetIds: [42] })
  })

  it('treats an empty inline attachment list as complete while older responses fall back', async () => {
    const row = mediaRow()
    row.selection.resultAssets = []
    const loadMaterialDetail = vi.fn(() => Promise.resolve({ item: row.selection.item, assets: [] }))
    await hydrateResultDraftMedia({ loadMaterialDetail, meta: {}, rows: [row], statusOk: true })
    expect(loadMaterialDetail).not.toHaveBeenCalled()
    delete row.selection.resultAssets
    await hydrateResultDraftMedia({ loadMaterialDetail, meta: {}, rows: [row, row], statusOk: true })
    expect(loadMaterialDetail).toHaveBeenCalledExactlyOnceWith(1, { signal: undefined })
  })

  it('loads fallback media concurrently within the configured bound and preserves row order', async () => {
    const rows = Array.from({ length: 5 }, (_, index) => {
      const row = mediaRow()
      row.selection.item = { ...row.selection.item, id: index + 1 }
      row.selection.id = index + 1
      return row
    })
    const pending = new Map<number, () => void>()
    let inFlight = 0
    let peak = 0
    const read = vi.fn((id: number) => new Promise<MaterialDetail>((resolve) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      pending.set(id, () => {
        inFlight--
        resolve({ item: rows[id - 1].selection.item, assets: [{ id: id + 100, itemId: id, fileName: '图.png', mimeType: 'image/png', fileSize: 1, sortOrder: 0, dataUrl: null }] })
      })
    }))
    const result = hydrateResultDraftMedia({ loadMaterialDetail: read, meta: {}, rows: [...rows, rows[0]], statusOk: true, concurrency: 2 })
    await Promise.resolve()
    expect(read).toHaveBeenCalledTimes(2)
    pending.get(2)!()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3))
    pending.get(3)!()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(4))
    pending.get(1)!()
    pending.get(4)!()
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(5))
    pending.get(5)!()
    const hydrated = await result
    expect(peak).toBe(2)
    expect(hydrated.assets.map((asset) => asset.id)).toEqual([101, 102, 103, 104, 105])
    expect(hydrated.payload.sequence).toEqual([1, 2, 3, 4, 5, 1])
  })

  it('cancels in-flight fallback requests and stops starting queued media', async () => {
    const controller = new AbortController()
    const rows = Array.from({ length: 6 }, (_, index) => {
      const row = mediaRow()
      row.selection.item = { ...row.selection.item, id: index + 1 }
      return row
    })
    const read = vi.fn((_id: number, options?: { signal?: AbortSignal }) => new Promise<MaterialDetail>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new DOMException('已取消', 'AbortError')), { once: true })
    }))
    const pending = hydrateResultDraftMedia({ loadMaterialDetail: read, meta: {}, rows, signal: controller.signal, statusOk: true, concurrency: 2 })
    expect(read).toHaveBeenCalledTimes(2)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('does not start media requests after generation is cancelled', async () => {
    const controller = new AbortController()
    const loadMaterialDetail = vi.fn()
    controller.abort()

    await expect(hydrateResultDraftMedia({
      loadMaterialDetail,
      meta: {},
      rows: [mediaRow()],
      signal: controller.signal,
      statusOk: true,
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(loadMaterialDetail).not.toHaveBeenCalled()
  })

  it('propagates cancellation from an in-flight media request', async () => {
    const controller = new AbortController()
    const loadMaterialDetail = vi.fn(() => {
      controller.abort()
      return Promise.reject(new Error('transport interrupted'))
    })

    await expect(hydrateResultDraftMedia({
      loadMaterialDetail,
      meta: {},
      rows: [mediaRow()],
      signal: controller.signal,
      statusOk: true,
    })).rejects.toMatchObject({ name: 'AbortError' })
  })
})


it('applies saved media atomically only while the original unedited result is current', () => {
  const state = { ...DEFAULT_RESULT_DRAFT_STATE }
  const action = { type: 'savedMedia' as const, expected: state, media: {
    resultMediaPayload: { version: 1 as const, sequence: [], items: {} }, resultMediaAssets: [],
  } }
  expect(resultDraftStateReducer(state, action)).toEqual({ ...state, ...action.media })
  for (const patch of [{ resultRows: [] }, { resultMediaPayload: action.media.resultMediaPayload }, { resultMediaAssets: [] }, { resultEditMode: true }]) {
    const changed = { ...state, ...patch }
    expect(resultDraftStateReducer(changed, action)).toBe(changed)
  }
  expect(resultDraftStateReducer(state, { key: 'resultText', value: 'updated' }).resultText).toBe('updated')
})
