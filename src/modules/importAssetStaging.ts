import { BackendResponseError, type BinaryImportAssetRequest } from '../backend'
import { optimizedImageBinaryUpload, type BinaryImageUpload } from './appSupport'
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

// 单次请求限制与服务端一致；编码后的头留出空间给认证及其他请求头。
const IMPORT_ASSET_BATCH_ITEMS = 8
const IMPORT_ASSET_BATCH_BYTES = 32 * 1024 * 1024
const IMPORT_ASSET_BATCH_HEADER_BYTES = 7000

type BatchAssetGroup = { clientItemId: string; files: File[] }
type BatchAssetResult = { clientItemId: string; assetIndex: number; ok: boolean; error?: string }

export async function stageImportBatchAssets(options: {
  sessionId: number
  groups: BatchAssetGroup[]
  concurrency: number
  isCancelled: () => boolean
  onProgress: (progress: UploadProgress) => void
  progress: ImportAssetProgress
  stageAsset: (request: BinaryImportAssetRequest) => Promise<unknown>
  stageBatch: (requests: BinaryImportAssetRequest[]) => Promise<BatchAssetResult[]>
  prepareImage?: (file: File) => Promise<BinaryImageUpload>
}) {
  const entries = options.groups.flatMap((group) => group.files.map((file, assetIndex) => ({ clientItemId: group.clientItemId, file, assetIndex })))
  let uploadedImages = options.progress.uploadedImages
  let useSingle = false
  const report = (request: BinaryImportAssetRequest) => {
    uploadedImages += 1
    options.onProgress({
      done: Math.min(options.progress.totalSteps, options.progress.processedItems + uploadedImages),
      total: options.progress.totalSteps, label: request.fileName,
      phase: `正在暂存第 ${options.progress.batchIndex + 1}/${options.progress.batchTotal} 批`, cancelable: true,
    })
  }
  const headerLength = (requests: BinaryImportAssetRequest[]) => encodeURIComponent(JSON.stringify({
    sessionId: options.sessionId,
    items: requests.map((request) => ({
      clientItemId: request.clientItemId, assetIndex: request.assetIndex, fileName: request.fileName,
      mimeType: request.mimeType, fileSize: request.blob.size,
      thumbnailMimeType: request.thumbnailMimeType ?? '', thumbnailSize: request.thumbnailBlob?.size ?? 0,
    })),
  })).length
  const send = async (requests: BinaryImportAssetRequest[]) => {
    if (options.isCancelled()) return
    let results: BatchAssetResult[] | undefined
    if (!useSingle) {
      try { results = await options.stageBatch(requests) } catch (error) {
        // 兼容尚未升级的服务端；其他错误可能已经部分写入，不能自动重放。
        if (!(error instanceof BackendResponseError) || ![404, 405].includes(error.status)) throw error
        useSingle = true
      }
    }
    if (useSingle) {
      for (const request of requests) {
        if (options.isCancelled()) break
        await options.stageAsset(request)
        report(request)
      }
    } else {
      for (let index = 0; index < requests.length; index += 1) {
        const request = requests[index]
        const result = results?.[index]
        if (!result || result.clientItemId !== request.clientItemId || result.assetIndex !== request.assetIndex) throw new Error('导入素材批量响应不完整')
        if (!result.ok) throw new Error(result.error || '导入素材暂存失败')
        report(request)
      }
    }
    await yieldToMainThread()
  }
  const width = Math.max(1, Math.min(IMPORT_ASSET_BATCH_ITEMS, options.concurrency))
  for (let offset = 0; offset < entries.length && !options.isCancelled(); offset += width) {
    const prepared = await Promise.all(entries.slice(offset, offset + width).map(async ({ clientItemId, file, assetIndex }) => {
      const image = await (options.prepareImage?.(file) ?? optimizedImageBinaryUpload(file, { preserveOriginal: true }))
      return {
        sessionId: options.sessionId, clientItemId, assetIndex, fileName: image.fileName, mimeType: image.mimeType,
        blob: image.blob, thumbnailMimeType: image.thumbnailMimeType, thumbnailBlob: image.thumbnailBlob,
      }
    }))
    let requests: BinaryImportAssetRequest[] = []
    let bytes = 0
    for (const request of prepared) {
      const size = request.blob.size + (request.thumbnailBlob?.size ?? 0)
      if (requests.length && (requests.length >= IMPORT_ASSET_BATCH_ITEMS || bytes + size > IMPORT_ASSET_BATCH_BYTES || headerLength([...requests, request]) > IMPORT_ASSET_BATCH_HEADER_BYTES)) {
        await send(requests)
        requests = []
        bytes = 0
      }
      if (options.isCancelled()) break
      if (headerLength([request]) > IMPORT_ASSET_BATCH_HEADER_BYTES) {
        await options.stageAsset(request)
        report(request)
        continue
      }
      requests.push(request)
      bytes += size
    }
    if (requests.length) await send(requests)
  }
  return uploadedImages
}