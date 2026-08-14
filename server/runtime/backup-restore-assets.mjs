import { decodeBackupImageBuffer } from '../media/assets.mjs'

export async function prepareBackupRestoreAssets(backup, options = {}) {
  const cacheLimit = Math.max(0, Math.min(
    256 * 1024 * 1024,
    Number(process.env.BACKUP_RESTORE_ASSET_CACHE_BYTES) || 64 * 1024 * 1024,
  ))
  const cache = new WeakMap()
  let cacheSize = 0
  let validationComplete = false
  const readAssetBuffer = options.readAssetBuffer ?? (async () => null)
  const assetBuffer = async (asset) => {
    if (asset?.dataBase64) return Buffer.from(`${asset.dataBase64}`.replace(/^data:[^;]+;base64,/, ''), 'base64')
    if (asset?.assetPath) return readAssetBuffer(asset)
    return null
  }
  const thumbnailBuffer = async (asset) => {
    if (asset?.thumbnailDataBase64) return Buffer.from(`${asset.thumbnailDataBase64}`.replace(/^data:[^;]+;base64,/, ''), 'base64')
    if (!asset?.thumbnailAssetPath) return null
    try {
      return await readAssetBuffer({
        ...asset,
        fileName: `${asset?.fileName ?? '图片'} 缩略图`,
        assetPath: asset.thumbnailAssetPath,
      })
    } catch {
      return null
    }
  }
  const requireBackupAssetBuffer = async (asset) => {
    const cached = asset && typeof asset === 'object' ? cache.get(asset) : null
    if (cached) {
      if (validationComplete) {
        cache.delete(asset)
        cacheSize -= cached.buffer.length + (cached.thumbnailBuffer?.length ?? 0)
      }
      return cached
    }
    const buffer = await assetBuffer(asset)
    if (!buffer?.length) throw new Error(`备份缺少图片数据：${asset?.fileName ?? asset?.assetPath ?? '未知图片'}`)
    const thumbnail = await thumbnailBuffer(asset)
    const restored = {
      buffer,
      thumbnailBuffer: thumbnail,
      asset,
      image: decodeBackupImageBuffer(asset, buffer, thumbnail),
    }
    const restoredBytes = buffer.length + (thumbnail?.length ?? 0)
    if (!validationComplete && cacheSize + restoredBytes <= cacheLimit) {
      cache.set(asset, restored)
      cacheSize += restoredBytes
    }
    return restored
  }
  const assets = [
    ...backup.groups.flatMap((group) => (group.items ?? []).flatMap((item) => item?.assets ?? [])),
    ...(backup.backgroundAssets ?? []),
    ...(backup.history ?? []).flatMap((entry) => entry?.media?.items?.flatMap((item) => item?.assets ?? []) ?? []),
    ...(backup.memoryCards ?? []).flatMap((card) => card?.mediaAssets ?? []),
  ]
  for (const asset of assets) await requireBackupAssetBuffer(asset)
  validationComplete = true
  return requireBackupAssetBuffer
}
