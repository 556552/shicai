import { MAX_IMAGE_BYTES, MAX_THUMBNAIL_BYTES } from '../media/assets.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { BINARY_IMPORT_BATCH, BINARY_IMPORT_FILES, withImportQuotaLock } from './import-binary.mjs'

export const IMPORT_BINARY_BATCH_MAX_ITEMS = 8
export const IMPORT_BINARY_BATCH_MAX_BYTES = 32 * 1024 * 1024

// 元数据只来自请求头；每部分正文按声明长度写入独立临时文件并再次检查图片。
export function parseImportBinaryBatch(header) {
  if (typeof header !== 'string' || header.length > 8192) throw new Error('二进制导入批次元数据无效')
  let payload
  try { payload = JSON.parse(decodeURIComponent(header)) } catch { throw new Error('二进制导入批次元数据无效') }
  const sessionId = Number(payload?.sessionId)
  if (!Number.isSafeInteger(sessionId) || sessionId <= 0 || !Array.isArray(payload?.items)
      || payload.items.length < 1 || payload.items.length > IMPORT_BINARY_BATCH_MAX_ITEMS) throw new Error('二进制导入批次元数据无效')
  let totalBytes = 0
  const seen = new Set()
  const items = payload.items.map((item) => {
    const clientItemId = typeof item?.clientItemId === 'string' ? item.clientItemId.trim() : ''
    const fileName = typeof item?.fileName === 'string' ? item.fileName.trim() : ''
    const mimeType = typeof item?.mimeType === 'string' ? item.mimeType.trim() : ''
    const thumbnailMimeType = typeof item?.thumbnailMimeType === 'string' ? item.thumbnailMimeType.trim() : ''
    const { assetIndex, fileSize } = item ?? {}
    const thumbnailSize = item?.thumbnailSize ?? 0
    if (!clientItemId || clientItemId.length > 120 || !fileName || fileName.length > 240 || !mimeType || mimeType.length > 120
        || thumbnailMimeType.length > 120 || !Number.isSafeInteger(assetIndex) || assetIndex < 0
        || !Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > MAX_IMAGE_BYTES
        || !Number.isSafeInteger(thumbnailSize) || thumbnailSize < 0 || thumbnailSize > MAX_THUMBNAIL_BYTES
        || (thumbnailSize > 0 && !thumbnailMimeType)) throw new Error('二进制导入批次元数据无效')
    const key = JSON.stringify([clientItemId, assetIndex])
    if (seen.has(key)) throw new Error('二进制导入批次包含重复素材')
    seen.add(key)
    totalBytes += fileSize + thumbnailSize
    return { sessionId, clientItemId, assetIndex, fileName, mimeType, fileSize, thumbnailMimeType, thumbnailSize }
  })
  if (totalBytes > IMPORT_BINARY_BATCH_MAX_BYTES) throw new Error('二进制导入批次超过容量上限')
  return { items, totalBytes }
}

// 一次预检为本批全部文件预留上界；空间不足时逐项回退，以保留部分成功与重试行为。
export async function stageImportBinaryBatch(items, { importStorageStatus, stage, isCancelled = () => false }) {
  return withImportQuotaLock(async () => {
    const total = items.reduce((sum, item) => sum + item.fileSize + item.thumbnailSize, 0)
    const capacity = await importStorageStatus(total, { skipUsageScan: true })
    const results = []
    for (const item of items) {
      // 客户端断开后不再开始新的暂存；已提交的素材仍可幂等重试。
      if (isCancelled()) break
      try {
        const { files, ...payload } = item
        const result = await stage({ ...payload, [BINARY_IMPORT_FILES]: files, [BINARY_IMPORT_BATCH]: { skipCapacity: capacity.ok } })
        results.push({ clientItemId: item.clientItemId, assetIndex: item.assetIndex, ok: true, response: result?.response })
      } catch (error) {
        results.push({ clientItemId: item.clientItemId, assetIndex: item.assetIndex, ok: false, error: errorMessage(error) })
        break
      }
    }
    return { results }
  })
}