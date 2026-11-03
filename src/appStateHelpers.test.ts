import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_QUOTE_WORKSPACE_STATE, hydrateResultDraftMedia, normalizedFilterText, type ResultDraftRow } from './modules/appStateHelpers'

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
