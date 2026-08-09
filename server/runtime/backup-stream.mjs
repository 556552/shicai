import { readFile } from 'node:fs/promises'
import { resolveMaterialAssetPath } from '../media/assets.mjs'

// 路径模式不保留文件 Buffer，避免大型备份按素材总量占用内存。
export function createBackupFileReader({ assetMode, warnings, onBytes }) {
  const fileCache = new Map()
  const countedFilePaths = new Set()
  return async (filePath, label) => {
    if (assetMode !== 'path' && fileCache.has(filePath)) return fileCache.get(filePath)
    const pending = readFile(resolveMaterialAssetPath(filePath))
      .then((content) => {
        if (!countedFilePaths.has(filePath)) {
          countedFilePaths.add(filePath)
          onBytes(content.length)
        }
        return content
      })
      .catch(() => {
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
