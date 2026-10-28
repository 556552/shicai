import { describe, expect, it, vi } from 'vitest'
import { BackendResponseError } from '../backend'
import { stageImportBatchAssets, stageImportDraftAssets } from './importAssetStaging'

function testFile(name: string, value: number) {
  return Object.assign(new Blob([new Uint8Array([value])], { type: 'image/png' }), {
    lastModified: 0,
    name,
    webkitRelativePath: '',
  }) as File
}

describe('import asset staging', () => {
  it('settles active workers and stops assigning files after the first failure', async () => {
    const files = Array.from({ length: 5 }, (_, index) => testFile(`asset-${index}.png`, index))
    const started: number[] = []

    await expect(stageImportDraftAssets({
      clientItemId: 'item-1',
      concurrency: 2,
      files,
      isCancelled: () => false,
      onProgress: () => undefined,
      progress: { batchIndex: 0, batchTotal: 1, processedItems: 0, uploadedImages: 0, totalSteps: 6 },
      sessionId: 1,
      stageAsset: async (request) => {
        started.push(request.assetIndex)
        if (request.assetIndex === 1) throw new Error('upload failed')
        await new Promise((resolve) => setTimeout(resolve, 5))
      },
    })).rejects.toThrow('upload failed')
    expect(started.sort((left, right) => left - right)).toEqual([0, 1])
  })

  it('batches images across items in order and preserves progress', async () => {
    const batches: string[][] = []
    const progress: number[] = []
    const result = await stageImportBatchAssets({
      sessionId: 1, groups: [
        { clientItemId: 'one', files: [testFile('a.png', 1)] },
        { clientItemId: 'two', files: [testFile('b.png', 2), testFile('c.png', 3)] },
      ], concurrency: 3, isCancelled: () => false,
      onProgress: (value) => progress.push(value.done),
      progress: { batchIndex: 0, batchTotal: 1, processedItems: 0, uploadedImages: 0, totalSteps: 5 },
      prepareImage: (file) => Promise.resolve({ fileName: file.name, mimeType: file.type, blob: file }),
      stageAsset: vi.fn(),
      stageBatch: (requests) => {
        batches.push(requests.map((request) => `${request.clientItemId}:${request.assetIndex}`))
        return Promise.resolve(requests.map((request) => ({ clientItemId: request.clientItemId, assetIndex: request.assetIndex, ok: true })))
      },
    })
    expect(result).toBe(3)
    expect(batches).toEqual([['one:0', 'two:0', 'two:1']])
    expect(progress).toEqual([1, 2, 3])
  })

  it('stops at a partial failure without replaying successful items', async () => {
    const single = vi.fn()
    const batch = vi.fn((requests: { clientItemId: string; assetIndex: number }[]) => Promise.resolve([
      { ...requests[0], ok: true }, { ...requests[1], ok: false, error: '容量不足' },
    ]))
    const progress: number[] = []
    await expect(stageImportBatchAssets({
      sessionId: 1, groups: [{ clientItemId: 'one', files: [testFile('a', 1), testFile('b', 2), testFile('c', 3)] }],
      concurrency: 3, isCancelled: () => false, onProgress: (value) => progress.push(value.done),
      progress: { batchIndex: 0, batchTotal: 1, processedItems: 0, uploadedImages: 0, totalSteps: 4 },
      prepareImage: (file) => Promise.resolve({ fileName: file.name, mimeType: file.type, blob: file }),
      stageAsset: single, stageBatch: batch,
    })).rejects.toThrow('容量不足')
    expect(single).not.toHaveBeenCalled()
    expect(batch).toHaveBeenCalledTimes(1)
    expect(progress).toEqual([1])
  })

  it('falls back to single uploads only when the batch endpoint is unavailable', async () => {
    const single = vi.fn(() => Promise.resolve(undefined))
    const batch = vi.fn(() => Promise.reject(new BackendResponseError('missing', { status: 404 })))
    const result = await stageImportBatchAssets({
      sessionId: 1, groups: [{ clientItemId: 'one', files: [testFile('a', 1), testFile('b', 2)] }],
      concurrency: 2, isCancelled: () => false, onProgress: () => undefined,
      progress: { batchIndex: 0, batchTotal: 1, processedItems: 0, uploadedImages: 0, totalSteps: 3 },
      prepareImage: (file) => Promise.resolve({ fileName: file.name, mimeType: file.type, blob: file }),
      stageAsset: single, stageBatch: batch,
    })
    expect(result).toBe(2)
    expect(batch).toHaveBeenCalledTimes(1)
    expect(single).toHaveBeenCalledTimes(2)
  })


  it('never replays uncertain network failures and stops further batches after cancellation', async () => {
    const groups = [{ clientItemId: 'one', files: Array.from({ length: 4 }, (_, index) => testFile(`${index}.png`, index)) }]
    const single = vi.fn(() => Promise.resolve(undefined))
    const progress = { batchIndex: 0, batchTotal: 1, processedItems: 0, uploadedImages: 0, totalSteps: 5 }
    const options = {
      sessionId: 1, groups, concurrency: 2, onProgress: () => undefined, progress,
      prepareImage: (file: File) => Promise.resolve({ fileName: file.name, mimeType: file.type, blob: file }),
      stageAsset: single,
    }
    const failed = vi.fn(() => Promise.reject(new Error('连接断开')))
    await expect(stageImportBatchAssets({ ...options, isCancelled: () => false, stageBatch: failed })).rejects.toThrow('连接断开')
    expect(failed).toHaveBeenCalledTimes(1)
    expect(single).not.toHaveBeenCalled()
    let cancelled = false
    const batch = vi.fn((requests: { clientItemId: string; assetIndex: number }[]) => {
      cancelled = true
      return Promise.resolve(requests.map((request) => ({ ...request, ok: true })))
    })
    expect(await stageImportBatchAssets({ ...options, isCancelled: () => cancelled, stageBatch: batch })).toBe(2)
    expect(batch).toHaveBeenCalledTimes(1)
  })

})
