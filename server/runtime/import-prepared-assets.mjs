import { mkdir, open, readdir, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { writePrivateFileAtomic } from '../utils/private-files.mjs'
import { MAX_IMAGE_BYTES, MAX_THUMBNAIL_BYTES, MEDIA_DATA_DIR, assetStoredPaths, resolveMaterialAssetPath, saveMaterialAsset, sha256 } from '../media/assets.mjs'

const journalRoot = path.join(MEDIA_DATA_DIR, 'uploads', 'import-prepared-journal')

// 新建目录项也要持久化；仅 fsync 标记所在目录不足以保证其父目录断电后仍存在。
async function syncDirectory(directory) {
  let handle
  try { handle = await open(directory, 'r'); await handle.sync() } catch (error) {
    if (!['EACCES', 'EINVAL', 'EISDIR', 'ENOTSUP', 'EPERM'].includes(error?.code)) throw error
  } finally { await handle?.close().catch(() => undefined) }
}

// 固定句柄和大小读取，避免暂存文件增长或被替换时分配无界内存。
async function readSnapshot(filePath, maxBytes, name, allowEmpty = false) {
  const file = await open(filePath, 'r')
  try {
    const before = await file.stat()
    if (!before.isFile() || (!allowEmpty && !before.size)) throw new Error(`暂存图片为空：${name}`)
    if (before.size > maxBytes) throw new Error(`图片超过 ${Math.round(maxBytes / 1024 / 1024)}MB：${name}`)
    const buffer = Buffer.alloc(before.size)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) throw new Error(`暂存图片读取不完整：${name}`)
      offset += bytesRead
    }
    const after = await file.stat()
    if ([before.dev, before.ino, before.size, before.mtimeMs, before.ctimeMs].join(':') !==
        [after.dev, after.ino, after.size, after.mtimeMs, after.ctimeMs].join(':')) {
      throw new Error(`暂存图片读取期间发生变化：${name}`)
    }
    return { buffer, identity: importPreparedFileIdentity(after) }
  } finally { await file.close() }
}

export function importPreparedFileIdentity(info) {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':')
}

/** 先持久化回收标记，再在数据库租约外预写本批的独立素材文件。 */
export async function prepareImportAssetBatch(sessionId, jobId, assetsByClientId, resolvePath) {
  const relativeDirectory = `import-prepared/${sessionId}/${jobId}`
  const journalDirectory = path.join(journalRoot, `${sessionId}`)
  const marker = path.join(journalDirectory, jobId)
  const byClientId = new Map()
  const paths = []
  let marked = false
  for (const [clientId, entries] of assetsByClientId) {
    if (!entries.length) continue
    const assets = []
    try {
      if (!marked) {
        await mkdir(journalDirectory, { recursive: true })
        await syncDirectory(journalRoot)
        await syncDirectory(path.dirname(journalRoot))
        await writePrivateFileAtomic(marker, '')
        marked = true
      }
      for (const [index, entry] of entries.entries()) {
        const imageSnapshot = await readSnapshot(resolvePath(entry.stagingFilePath), MAX_IMAGE_BYTES, entry.fileName)
        const buffer = imageSnapshot.buffer
        const hash = sha256(buffer)
        if (entry.contentHash && entry.contentHash !== hash) throw new Error(`暂存图片校验失败：${entry.fileName}`)
        const thumbnailSnapshot = entry.thumbnailStagingFilePath
          ? await readSnapshot(resolvePath(entry.thumbnailStagingFilePath), MAX_THUMBNAIL_BYTES, `${entry.fileName} 缩略图`, true)
          : null
        const thumbnailBuffer = thumbnailSnapshot?.buffer
        const thumbnailHash = thumbnailBuffer ? sha256(thumbnailBuffer) : ''
        // 标准缩略图路径包含内容哈希；旧路径没有哈希时在提交前继续做身份复核。
        const encodedThumbnailHash = entry.thumbnailStagingFilePath?.match(/-([a-f0-9]{24})-thumb\.[a-z0-9]+$/i)?.[1]?.toLowerCase()
        if (encodedThumbnailHash && !thumbnailHash.startsWith(encodedThumbnailHash)) throw new Error(`暂存缩略图校验失败：${entry.fileName}`)
        const image = {
          fileName: entry.fileName, mimeType: entry.mimeType, buffer, hash,
          thumbnail: thumbnailBuffer ? { mimeType: entry.thumbnailMimeType, buffer: thumbnailBuffer, hash: thumbnailHash } : null,
        }
        const saved = await saveMaterialAsset(0, image, index, { relativeDirectory })
        paths.push(...assetStoredPaths(saved))
        assets.push({ key: importPreparedAssetKey(entry), asset: saved,
          imageIdentity: imageSnapshot.identity, thumbnailIdentity: thumbnailSnapshot?.identity ?? '',
          imageContentVerified: Boolean(entry.contentHash), thumbnailContentVerified: !thumbnailSnapshot || Boolean(encodedThumbnailHash) })
      }
      byClientId.set(clientId, { assets })
    } catch (error) {
      byClientId.set(clientId, { error })
    }
  }
  return { byClientId, paths, marker: marked ? marker : '', relativeDirectory }
}

export function importPreparedAssetKey(asset) {
  return JSON.stringify([asset.id, asset.fileName, asset.mimeType, asset.contentHash, asset.stagingFilePath,
    asset.thumbnailStagingFilePath, asset.thumbnailMimeType, asset.fileSize, asset.thumbnailSize])
}

// 只有确定提交或确定回滚才允许调用；未知提交结果交由延迟回收检查引用。
export async function finishPreparedImportBatch(batch, keepPaths = []) {
  if (!batch.marker) return
  const kept = new Set(keepPaths)
  let incomplete = false
  for (const storedPath of batch.paths) {
    if (kept.has(storedPath)) continue
    try { await unlink(resolveMaterialAssetPath(storedPath)) } catch (error) {
      if (error?.code !== 'ENOENT') incomplete = true
    }
  }
  if (incomplete) return
  const directory = path.join(MEDIA_DATA_DIR, 'uploads', 'materials', batch.relativeDirectory)
  const remaining = await readdir(directory).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  // 写失败留下的临时文件也必须交由延迟回收，不能过早删除唯一标记。
  const retainedNames = new Set([...kept].map((storedPath) => path.basename(storedPath)))
  if (remaining.some((name) => !retainedNames.has(name))) return
  await unlink(batch.marker).catch(() => undefined)
  await rmdir(path.join(journalRoot, path.basename(path.dirname(batch.marker)))).catch(() => undefined)
  await rmdir(directory).catch(() => undefined)
}