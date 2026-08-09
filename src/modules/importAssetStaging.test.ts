import { describe, expect, it } from 'vitest'
import { stageImportDraftAssets } from './importAssetStaging'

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
})
