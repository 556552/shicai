import { describe, expect, it, vi } from 'vitest'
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
    const result = await hydrateResultDraftMedia({ loadMaterialDetail, meta: {}, rows: [row, row], statusOk: true })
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
