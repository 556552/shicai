import { readFile } from 'node:fs/promises'
import { resolveMaterialAssetPath } from '../media/assets.mjs'
import { MAX_JSON_BODY_BYTES } from './config.mjs'

// JSON 每个逻辑引用都会再次编码；图片与原件共享预算，不能只累计去重后的磁盘字节。
export function createBackupJsonAssetBudget(assetMode) {
  let serializedBytes = 0
  return (bytes) => {
    if (assetMode !== 'base64') return
    serializedBytes += bytes
    if (serializedBytes > Math.floor(MAX_JSON_BODY_BYTES / 2)) {
      throw Object.assign(new Error('JSON 备份原件与媒体副本超过容量，请使用 ZIP 备份'), { code: 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED' })
    }
  }
}

// 路径模式不保留文件 Buffer，避免大型备份按素材总量占用内存。
export function createBackupFileReader({ assetMode, warnings, onBytes, signal }) {
  const fileCache = new Map()
  const countedFilePaths = new Set()
  return async (filePath, label) => {
    if (assetMode !== 'path' && fileCache.has(filePath)) return fileCache.get(filePath)
    const pending = readFile(resolveMaterialAssetPath(filePath), { signal })
      .then((content) => {
        if (!countedFilePaths.has(filePath)) {
          countedFilePaths.add(filePath)
          onBytes(content.length)
        }
        return content
      })
      .catch((error) => {
        if (signal?.aborted) throw error
        warnings.push(`图片文件缺失：${label}`)
        return null
      })
    if (assetMode !== 'path') fileCache.set(filePath, pending)
    return pending
  }
}

export async function addBackupZipEntry(zipFiles, filePath, content) {
  if (zipFiles?.add) await zipFiles.add(filePath, content)
  else zipFiles?.set(filePath, content)
}
