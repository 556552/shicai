import type { BinaryImportAssetRequest } from '../backend'
import { optimizedImageBinaryUpload } from './appSupport'
import { yieldToMainThread } from './appRuntime'

type ImportAssetProgress = {
  batchIndex: number
  batchTotal: number
  processedItems: number
  uploadedImages: number
  totalSteps: number
}

type UploadProgress = {
  done: number
  total: number
  label: string
  phase: string
  cancelable: boolean
}

export async function stageImportDraftAssets(options: {
  clientItemId: string
  concurrency: number
  files: File[]
  isCancelled: () => boolean
  onProgress: (progress: UploadProgress) => void
  progress: ImportAssetProgress
  sessionId: number
  stageAsset: (request: BinaryImportAssetRequest) => Promise<unknown>
}) {
  let uploadedImages = options.progress.uploadedImages
  let cursor = 0
  const errors: Error[] = []
  const workers = Array.from({ length: Math.min(options.concurrency, options.files.length) }, async () => {
    while (cursor < options.files.length && errors.length === 0) {
      const assetIndex = cursor
      cursor += 1
      if (options.isCancelled()) return
      try {
        const file = options.files[assetIndex]
        const image = await optimizedImageBinaryUpload(file, { preserveOriginal: true })
        if (options.isCancelled()) return
        await options.stageAsset({
          sessionId: options.sessionId,
          clientItemId: options.clientItemId,
          assetIndex,
          fileName: image.fileName,
          mimeType: image.mimeType,
          blob: image.blob,
          thumbnailMimeType: image.thumbnailMimeType,
          thumbnailBlob: image.thumbnailBlob,
        })
        uploadedImages += 1
        options.onProgress({
          done: Math.min(options.progress.totalSteps, options.progress.processedItems + uploadedImages),
          total: options.progress.totalSteps,
          label: file.name,
          phase: `正在暂存第 ${options.progress.batchIndex + 1}/${options.progress.batchTotal} 批`,
          cancelable: true,
        })
        await yieldToMainThread()
      } catch (error) {
        // 中文注释：停止领取新任务，但等待已开始的上传结束，避免任务被标记失败后仍有后台写入。
        errors.push(error instanceof Error ? error : new Error('导入素材暂存失败'))
      }
    }
  })
  await Promise.all(workers)
  if (errors[0]) throw errors[0]
  return uploadedImages
}
