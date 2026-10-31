import { acquireBackupGcLease } from '../runtime/backup-gc-lease.mjs'
import { deferLibraryFileGc } from '../runtime/library-file-gc.mjs'
import { createReadStream } from 'node:fs'
import { mkdir, open, readFile, stat, unlink } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseJsonObject } from '../utils/json.mjs'
import { isPathInside } from '../utils/paths.mjs'
import { writePrivateFileAtomic } from '../utils/private-files.mjs'
import {
  cachedMediaAssetRow,
  getCachedAssetDataUrl,
  hasCachedMissingMedia,
  MEDIA_CACHE_SECONDS,
  MEDIA_MISSING_CACHE_SECONDS,
  mediaMissingCacheKey,
  rememberMissingMedia,
  setCachedAssetDataUrl,
} from './cache.mjs'

const mediaDir = path.dirname(fileURLToPath(import.meta.url))

export const MEDIA_PROJECT_ROOT = path.resolve(process.env.APP_RESOURCE_ROOT || path.resolve(mediaDir, '..', '..'))
export const MEDIA_DATA_DIR = path.resolve(process.env.APP_DATA_DIR || path.join(MEDIA_PROJECT_ROOT, 'server-data'))
export const materialUploadDir = path.join(MEDIA_DATA_DIR, 'uploads', 'materials')
export const backgroundUploadDir = path.join(MEDIA_DATA_DIR, 'uploads', 'backgrounds')
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_THUMBNAIL_BYTES = 1024 * 1024
const MAX_BASE64_OVERHEAD_CHARS = 256
const MEDIA_REFERENCE_BATCH_SIZE = 400
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function imageExtension(mimeType) {
  if (mimeType === 'image/jpeg') return '.jpg'
  if (mimeType === 'image/png') return '.png'
  if (mimeType === 'image/webp') return '.webp'
  if (mimeType === 'image/gif') return '.gif'
  return '.img'
}

export function sniffImageMimeType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp'
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif'
  }
  return null
}

export function assertImageMimeMatches(buffer, mimeType, fileName) {
  if (sniffImageMimeType(buffer) !== mimeType) {
    throw new Error(`图片内容与格式不一致：${fileName}`)
  }
}

export function decodeImageBase64(dataBase64, fileName, mimeType, maxBytes) {
  const rawBase64 = `${dataBase64 ?? ''}`.replace(/^data:[^;]+;base64,/, '')
  const maxBase64Length = Math.ceil(maxBytes * 4 / 3) + MAX_BASE64_OVERHEAD_CHARS
  if (rawBase64.length > maxBase64Length) {
    throw new Error(`图片超过 ${Math.round(maxBytes / 1024 / 1024)}MB：${fileName}`)
  }
  const buffer = Buffer.from(rawBase64, 'base64')
  if (!buffer.length) throw new Error(`图片内容为空：${fileName}`)
  if (buffer.length > maxBytes) throw new Error(`图片超过 ${Math.round(maxBytes / 1024 / 1024)}MB：${fileName}`)
  assertImageMimeMatches(buffer, mimeType, fileName)
  return buffer
}

export function decodeImageUpload(image) {
  const fileName = `${image?.fileName ?? 'image'}`.trim().slice(0, 255) || 'image'
  const mimeType = `${image?.mimeType ?? ''}`.trim().toLowerCase()
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new Error(`不支持的图片格式：${fileName}`)
  }

  const buffer = decodeImageBase64(image?.dataBase64, fileName, mimeType, MAX_IMAGE_BYTES)
  const thumbnailMimeType = `${image?.thumbnailMimeType ?? ''}`.trim().toLowerCase()
  const thumbnailBuffer = image?.thumbnailDataBase64 && ALLOWED_IMAGE_MIME_TYPES.has(thumbnailMimeType)
    ? decodeImageBase64(image.thumbnailDataBase64, `${fileName} 缩略图`, thumbnailMimeType, MAX_THUMBNAIL_BYTES)
    : null
  return decodeImageBufferUpload({ fileName, mimeType, buffer, thumbnailMimeType, thumbnailBuffer })
}

export function decodeImageBufferUpload(image) {
  const fileName = `${image?.fileName ?? 'image'}`.trim().slice(0, 255) || 'image'
  const mimeType = `${image?.mimeType ?? ''}`.trim().toLowerCase()
  const buffer = Buffer.isBuffer(image?.buffer) ? image.buffer : Buffer.from(image?.buffer ?? [])
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) throw new Error(`不支持的图片格式：${fileName}`)
  if (!buffer.length) throw new Error(`图片内容为空：${fileName}`)
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error(`图片超过 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)}MB：${fileName}`)
  assertImageMimeMatches(buffer, mimeType, fileName)
  const thumbnailMimeType = `${image?.thumbnailMimeType ?? ''}`.trim().toLowerCase()
  const thumbnailBuffer = image?.thumbnailBuffer
    ? (Buffer.isBuffer(image.thumbnailBuffer) ? image.thumbnailBuffer : Buffer.from(image.thumbnailBuffer))
    : null
  let thumbnail = null
  if (thumbnailBuffer && ALLOWED_IMAGE_MIME_TYPES.has(thumbnailMimeType)) {
    if (thumbnailBuffer.length > MAX_THUMBNAIL_BYTES) throw new Error(`图片超过 1MB：${fileName} 缩略图`)
    assertImageMimeMatches(thumbnailBuffer, thumbnailMimeType, `${fileName} 缩略图`)
    if (thumbnailBuffer.length < buffer.length) {
      thumbnail = { mimeType: thumbnailMimeType, buffer: thumbnailBuffer, hash: sha256(thumbnailBuffer) }
    }
  }
  return {
    fileName,
    mimeType,
    buffer,
    hash: sha256(buffer),
    thumbnail,
  }
}

export async function inspectImageFile(filePath, { fileName: rawFileName, mimeType: rawMimeType, maxBytes = MAX_IMAGE_BYTES }) {
  const fileName = `${rawFileName ?? 'image'}`.trim().slice(0, 255) || 'image'
  const mimeType = `${rawMimeType ?? ''}`.trim().toLowerCase()
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) throw new Error(`不支持的图片格式：${fileName}`)
  const metadata = await stat(filePath)
  if (!metadata.isFile() || metadata.size <= 0) throw new Error(`图片内容为空：${fileName}`)
  if (metadata.size > maxBytes) throw new Error(`图片超过 ${Math.round(maxBytes / 1024 / 1024)}MB：${fileName}`)
  const handle = await open(filePath, 'r')
  const signature = Buffer.alloc(Math.min(16, metadata.size))
  try { await handle.read(signature, 0, signature.length, 0) } finally { await handle.close() }
  assertImageMimeMatches(signature, mimeType, fileName)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return { fileName, mimeType, fileSize: metadata.size, hash: hash.digest('hex'), sourcePath: filePath }
}

export function decodeBackupImage(asset, dataBase64) {
  const image = decodeImageUpload({
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    dataBase64,
    thumbnailMimeType: asset.thumbnailMimeType,
    thumbnailDataBase64: asset.thumbnailDataBase64,
  })
  const expectedHash = `${asset.contentHash ?? ''}`.trim().toLowerCase()
  if (expectedHash && image.hash !== expectedHash) {
    throw new Error(`备份图片哈希校验失败：${image.fileName}`)
  }
  const expectedSize = Number(asset.fileSize)
  if (Number.isFinite(expectedSize) && expectedSize > 0 && image.buffer.length !== expectedSize) {
    throw new Error(`备份图片大小校验失败：${image.fileName}`)
  }
  return image
}

export function decodeBackupImageBuffer(asset, buffer, thumbnailBuffer = null) {
  const image = decodeImageBufferUpload({
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    buffer,
    thumbnailMimeType: asset.thumbnailMimeType,
    thumbnailBuffer,
  })
  const expectedHash = `${asset.contentHash ?? ''}`.trim().toLowerCase()
  if (expectedHash && image.hash !== expectedHash) throw new Error(`备份图片哈希校验失败：${image.fileName}`)
  const expectedSize = Number(asset.fileSize)
  if (Number.isFinite(expectedSize) && expectedSize > 0 && image.buffer.length !== expectedSize) {
    throw new Error(`备份图片大小校验失败：${image.fileName}`)
  }
  return image
}

function dateFolderName(date = new Date()) {
  const pad = (value) => value.toString().padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

function storedImageFileName(image, suffix = '') {
  return `${image.hash.slice(0, 24)}-${randomBytes(4).toString('hex')}${suffix}${imageExtension(image.mimeType)}`
}

export async function saveMaterialAsset(itemId, image, sortOrder, options = {}) {
  // 预写目录由导入任务生成，限制相对路径避免其他调用方逃逸素材目录。
  const dateFolder = options.relativeDirectory ?? dateFolderName()
  if (!/^(?:[0-9]{8}|import-prepared\/[1-9][0-9]*\/[0-9a-f-]{36})$/.test(dateFolder)) throw new Error('素材图片目录无效')
  const fileName = storedImageFileName(image)
  const thumbnailFileName = image.thumbnail
    ? storedImageFileName({ ...image, mimeType: image.thumbnail.mimeType }, '-thumb')
    : ''
  const relativePath = path.posix.join('uploads', 'materials', dateFolder, fileName)
  const thumbnailPath = thumbnailFileName
    ? path.posix.join('uploads', 'materials', dateFolder, thumbnailFileName)
    : null
  const absoluteDir = path.join(materialUploadDir, dateFolder)
  const absolutePath = path.join(absoluteDir, fileName)
  const absoluteThumbnailPath = thumbnailFileName ? path.join(absoluteDir, thumbnailFileName) : null
  await mkdir(absoluteDir, { recursive: true })
  const completedPaths = []
  try {
    await writePrivateFileAtomic(absolutePath, image.buffer)
    completedPaths.push(absolutePath)
    if (image.thumbnail && absoluteThumbnailPath) {
      await writePrivateFileAtomic(absoluteThumbnailPath, image.thumbnail.buffer)
      completedPaths.push(absoluteThumbnailPath)
    }
  } catch (error) {
    await Promise.all(completedPaths.map((completedPath) => unlink(completedPath).catch(() => undefined)))
    throw error
  }
  return {
    itemId,
    assetType: 'image',
    fileName: image.fileName,
    filePath: relativePath,
    mimeType: image.mimeType,
    fileSize: image.buffer.length,
    contentHash: image.hash,
    thumbnailPath,
    thumbnailMimeType: image.thumbnail?.mimeType ?? null,
    thumbnailSize: image.thumbnail?.buffer.length ?? 0,
    sortOrder,
  }
}

export async function saveBackgroundAsset(image) {
  const dateFolder = dateFolderName()
  const fileName = storedImageFileName(image)
  const thumbnailFileName = image.thumbnail
    ? storedImageFileName({ ...image, mimeType: image.thumbnail.mimeType }, '-thumb')
    : ''
  const relativePath = path.posix.join('uploads', 'backgrounds', dateFolder, fileName)
  const thumbnailPath = thumbnailFileName
    ? path.posix.join('uploads', 'backgrounds', dateFolder, thumbnailFileName)
    : null
  const absoluteDir = path.join(backgroundUploadDir, dateFolder)
  const absolutePath = path.join(absoluteDir, fileName)
  const absoluteThumbnailPath = thumbnailFileName ? path.join(absoluteDir, thumbnailFileName) : null
  await mkdir(absoluteDir, { recursive: true })
  const completedPaths = []
  try {
    await writePrivateFileAtomic(absolutePath, image.buffer)
    completedPaths.push(absolutePath)
    if (image.thumbnail && absoluteThumbnailPath) {
      await writePrivateFileAtomic(absoluteThumbnailPath, image.thumbnail.buffer)
      completedPaths.push(absoluteThumbnailPath)
    }
  } catch (error) {
    await Promise.all(completedPaths.map((completedPath) => unlink(completedPath).catch(() => undefined)))
    throw error
  }
  return {
    fileName: image.fileName,
    filePath: relativePath,
    mimeType: image.mimeType,
    fileSize: image.buffer.length,
    contentHash: image.hash,
    thumbnailPath,
    thumbnailMimeType: image.thumbnail?.mimeType ?? null,
    thumbnailSize: image.thumbnail?.buffer.length ?? 0,
  }
}

export function resolveMaterialAssetPath(filePath) {
  const base = path.resolve(MEDIA_DATA_DIR)
  const resolved = path.resolve(base, filePath)
  if (!isPathInside(base, resolved)) {
    throw new Error('素材图片路径无效')
  }
  return resolved
}

export async function materialAssetDataUrl(filePath, mimeType) {
  const cacheKey = `${mimeType}:${filePath}`
  const cached = getCachedAssetDataUrl(cacheKey)
  if (cached !== undefined) return cached

  try {
    const content = await readFile(resolveMaterialAssetPath(filePath))
    const dataUrl = `data:${mimeType};base64,${content.toString('base64')}`
    setCachedAssetDataUrl(cacheKey, dataUrl)
    return dataUrl
  } catch {
    setCachedAssetDataUrl(cacheKey, null)
    return null
  }
}

function assetMediaVersion(row, variant) {
  if (variant === 'thumbnail' && row.thumbnail_path) {
    return `${row.thumbnail_size ?? 0}`
  }
  return `${row.content_hash ?? row.file_size ?? 0}`
}

export function assetMediaPath(scope, row, variant) {
  const version = encodeURIComponent(assetMediaVersion(row, variant))
  return `/api/media/${scope}/${Number(row.id)}/${variant}?v=${version}`
}

export function mediaAssetFromRow(row, scope) {
  const thumbnailVariant = row.thumbnail_path ? 'thumbnail' : 'original'
  return {
    id: Number(row.id),
    itemId: Number(row.item_id ?? row.source_item_id),
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size),
    sortOrder: Number(row.sort_order),
    sourceMeta: parseJsonObject(row.source_meta_json),
    dataUrl: null,
    url: assetMediaPath(scope, row, 'original'),
    thumbnailUrl: assetMediaPath(scope, row, thumbnailVariant),
  }
}

export function assetStoredPaths(asset) {
  return [
    asset?.filePath ?? asset?.file_path,
    asset?.thumbnailPath ?? asset?.thumbnail_path,
  ].filter(Boolean)
}

export async function removeMaterialFiles(filePaths, options = {}) {
  const results = await Promise.allSettled(filePaths.map((filePath) => unlink(resolveMaterialAssetPath(filePath))))
  // 回滚清理仍尽力而为；持久 GC 的真实 I/O 失败需保留标记供下次重试。
  if (options.strict) {
    const failure = results.find((result) => result.status === 'rejected' && result.reason?.code !== 'ENOENT')
    if (failure) throw failure.reason
  }
}

export async function removeUnreferencedMaterialFiles(conn, filePaths, options = {}) {
  const uniquePaths = [...new Set(filePaths.filter(Boolean))]
  if (!uniquePaths.length) return true
  const release = await acquireBackupGcLease(conn, 0)
  // 换图不等待备份；把旧路径持久入队，快照完成或进程重启后再核对引用并回收。
  const defer = () => options.defer === false ? undefined : deferLibraryFileGc(uniquePaths)
    .catch((error) => console.warn(`[media] 无法记录延迟回收，保留图片：${error.message}`))
  if (!release) { await defer(); return false }
  try { return await removeUnreferencedMaterialFilesLocked(conn, uniquePaths) }
  catch (error) { await defer(); throw error }
  finally { await release() }
}

async function removeUnreferencedMaterialFilesLocked(conn, uniquePaths) {
  const referenced = new Set()
  for (let offset = 0; offset < uniquePaths.length; offset += MEDIA_REFERENCE_BATCH_SIZE) {
    const paths = uniquePaths.slice(offset, offset + MEDIA_REFERENCE_BATCH_SIZE)
    const placeholders = paths.map(() => '?').join(', ')
    // 中文注释：以存储表为维度批量检查引用，避免回收 N 个文件时产生 N 次往返。
    for (const table of ['material_assets', 'generation_history_assets', 'background_assets']) {
      const [rows] = await conn.execute(
        `SELECT file_path, thumbnail_path FROM ${table}
         WHERE file_path IN (${placeholders}) OR thumbnail_path IN (${placeholders})`,
        [...paths, ...paths],
      )
      for (const row of rows) {
        if (row.file_path) referenced.add(row.file_path)
        if (row.thumbnail_path) referenced.add(row.thumbnail_path)
      }
    }
  }
  await removeMaterialFiles(uniquePaths.filter((filePath) => !referenced.has(filePath)), { strict: true })
  return true
}

function sendMissingMedia(res, sendJson, message) {
  res.extraHeaders = {
    ...(res.extraHeaders ?? {}),
    'cache-control': `private, max-age=${MEDIA_MISSING_CACHE_SECONDS}`,
  }
  sendJson(res, 404, { error: message })
}

function pipeMediaFileResponse(filePath, res) {
  if (res.destroyed || res.writableEnded) return
  const stream = createReadStream(filePath)
  const closeStream = () => stream.destroy()
  res.on('close', closeStream)
  stream.on('error', () => {
    res.off('close', closeStream)
    if (!res.headersSent) {
      res.writeHead(500)
      res.end('File read error')
      return
    }
    res.destroy()
  })
  stream.on('end', () => res.off('close', closeStream))
  stream.pipe(res)
}

export async function serveMediaAsset(req, res, url, options = {}) {
  const match = url.pathname.match(/^\/api\/media\/(material|history|background)\/(\d+)\/(original|thumbnail)$/)
  if (!match) return false
  const { withConfiguredConn, sendJson, securityHeaders = {} } = options
  if (typeof withConfiguredConn !== 'function' || typeof sendJson !== 'function') {
    throw new Error('媒体服务缺少必要依赖')
  }
  const [, scope, idText, variant] = match
  const id = Number(idText)
  if (!id) {
    sendMissingMedia(res, sendJson, '图片不存在')
    return true
  }

  const cacheKey = mediaMissingCacheKey(scope, id, variant)
  if (hasCachedMissingMedia(cacheKey)) {
    sendMissingMedia(res, sendJson, '图片文件缺失')
    return true
  }

  const row = await cachedMediaAssetRow(withConfiguredConn, scope, id)
  if (res.destroyed || res.writableEnded) return true
  if (!row) {
    rememberMissingMedia(cacheKey)
    sendMissingMedia(res, sendJson, '图片不存在')
    return true
  }

  const useThumbnail = variant === 'thumbnail' && row.thumbnail_path
  const filePath = useThumbnail ? row.thumbnail_path : row.file_path
  const mimeType = useThumbnail ? row.thumbnail_mime_type || row.mime_type : row.mime_type
  const absolutePath = resolveMaterialAssetPath(filePath)
  let fileStat
  try {
    fileStat = await stat(absolutePath)
    if (!fileStat.isFile()) throw new Error('not a file')
  } catch {
    rememberMissingMedia(cacheKey)
    sendMissingMedia(res, sendJson, '图片文件缺失')
    return true
  }

  if (res.destroyed || res.writableEnded) return true
  const etag = `"${scope}-${id}-${variant}-${fileStat.size}-${Math.trunc(fileStat.mtimeMs)}"`
  const headers = {
    ...securityHeaders,
    ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
    ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
    'content-type': mimeType,
    'content-length': String(fileStat.size),
    'cache-control': `private, max-age=${MEDIA_CACHE_SECONDS}`,
    etag,
    ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers)
    res.end()
    return true
  }
  res.writeHead(200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return true
  }
  pipeMediaFileResponse(absolutePath, res)
  return true
}
