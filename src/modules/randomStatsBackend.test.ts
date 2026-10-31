import { describe, expect, it, vi } from 'vitest'
import type { RandomItemStats } from '../randomEngine'
import { loadRandomItemStats } from './randomStatsBackend'

describe('complete candidate statistics', () => {
  it('keeps all 50001 IDs across bounded requests and forwards cancellation options', async () => {
    const itemIds = Array.from({ length: 50_001 }, (_, index) => index + 1)
    const options = { signal: new AbortController().signal }
    const readBatch = vi.fn((ids: number[]) => Promise.resolve(Object.fromEntries(ids.map((id) => [id, { missRounds: id }]))))
    const result = await loadRandomItemStats(itemIds, readBatch, options)
    expect(Object.keys(result)).toHaveLength(50_001)
    expect(result['50001']).toEqual({ missRounds: 50_001 })
    expect(readBatch).toHaveBeenCalledTimes(2)
    expect(readBatch).toHaveBeenNthCalledWith(1, itemIds.slice(0, 50_000), options)
    expect(readBatch).toHaveBeenNthCalledWith(2, [50_001], options)
  })

  it('deduplicates IDs and stops before subsequent requests after cancellation', async () => {
    const controller = new AbortController()
    const readBatch = vi.fn().mockImplementationOnce(() => { controller.abort(); return Promise.resolve({}) })
    await expect(loadRandomItemStats(Array.from({ length: 50_001 }, (_, index) => index + 1), readBatch, { signal: controller.signal })).rejects.toThrow()
    expect(readBatch).toHaveBeenCalledTimes(1)
    readBatch.mockResolvedValueOnce({ '1': { hitCount: 2 } } satisfies Record<string, RandomItemStats>)
    await expect(loadRandomItemStats([1, 1], readBatch)).resolves.toEqual({ '1': { hitCount: 2 } })
    expect(readBatch).toHaveBeenLastCalledWith([1], undefined)
  })

  it('rejects legacy display-page responses instead of silently dropping fairness', async () => {
    const readBatch = vi.fn().mockResolvedValueOnce([])
    await expect(loadRandomItemStats([1], readBatch)).rejects.toThrow('请更新服务端')
  })
})