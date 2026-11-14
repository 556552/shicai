import { materialFileGroupSql } from '../runtime/material-hierarchy.mjs'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, rename, stat, statfs, unlink, writeFile, link } from 'node:fs/promises'
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { isPathInside } from '../utils/paths.mjs'
import { httpError } from '../utils/errors.mjs'
import { dataDir } from '../runtime/config.mjs'
import {
  LIBRARY_FILE_ROOT, LIBRARY_FILE_MAX_BYTES, LIBRARY_FILE_QUOTA_BYTES,
  LIBRARY_FILE_DISK_WATERMARK_BYTES, LIBRARY_FILE_TEXT_MAX_BYTES, LIBRARY_FILE_TEXT_ENCODING,
  LIBRARY_FILE_PREVIEW_TICKET_TTL_MS,
} from '../runtime/library-file-config.mjs'
import { readLibraryText } from '../runtime/library-file-text.mjs'
import { transformLibraryHtml, transformLibraryCss } from '../runtime/library-file-html.mjs'
import { libraryReadingUrlResolver } from '../runtime/library-file-reading.mjs'
import { safeLibraryRelativePath } from '../runtime/library-file-archive.mjs'
import { renderLibraryReading } from '../runtime/library-reading-worker-client.mjs'

async function persistentPreviewSecret() {
  const configured = process.env.LIBRARY_FILE_PREVIEW_SECRET
  if (configured) {
    if (configured.length < 32) throw new Error('文件预览签名密钥至少需要 32 个字符')
    return createHash('sha256').update(configured).digest()
  }
  const secretPath = path.join(dataDir, 'library-file-preview-secret')
  await mkdir(dataDir, { recursive: true })
  const temporary = `${secretPath}.${randomUUID()}.pending`
  await writeFile(temporary, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  try { await link(temporary, secretPath) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
  finally { await unlink(temporary).catch(() => undefined) }
  const secret = (await readFile(secretPath, 'utf8')).trim()
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('文件预览签名密钥文件无效')
  return Buffer.from(secret, 'hex')
}
const previewSecret = await persistentPreviewSecret()
const previewTicketTtlMs = LIBRARY_FILE_PREVIEW_TICKET_TTL_MS
let reservedUploadBytes = 0
const FILE_MIME_TYPES = new Map(Object.entries({
  '.md': 'text/markdown', '.markdown': 'text/markdown', '.txt': 'text/plain', '.csv': 'text/csv',
  '.json': 'application/json', '.xml': 'application/xml', '.yaml': 'text/plain', '.yml': 'text/plain',
  '.pdf': 'application/pdf', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text', '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation', '.rtf': 'application/rtf', '.zip': 'application/zip',
  '.html': 'text/html', '.htm': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.heic': 'image/heic',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
}))

export function libraryMimeForName(name) { return FILE_MIME_TYPES.get(path.extname(name).toLowerCase()) || 'application/octet-stream' }

export function resolveLibraryFilePath(storedPath) {
  const value = `${storedPath ?? ''}`
  if (!value.startsWith('uploads/library-files/') || value.includes('\\') || value.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error('库文件存储路径无效')
  }
  const absolute = path.resolve(dataDir, value)
  if (!isPathInside(LIBRARY_FILE_ROOT, absolute)) throw new Error('库文件存储路径无效')
  return absolute
}

export async function libraryStoredBytes(conn) {
  const [[row]] = await conn.query(`SELECT COALESCE(SUM(byte_size), 0) AS total_bytes FROM (
    SELECT file_path, MAX(file_size) AS byte_size FROM (
      SELECT file_path, file_size FROM library_files
      UNION ALL SELECT file_path, file_size FROM library_file_resources
    ) library_objects GROUP BY file_path
  ) unique_library_objects`)
  return Number(row.total_bytes) || 0
}

export async function reserveLibraryUpload(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > LIBRARY_FILE_MAX_BYTES) throw httpError('文件超过上传容量限制', 413)
  await mkdir(LIBRARY_FILE_ROOT, { recursive: true })
  // 临时文件与不可变原件复制同时存在，物理预留按双份计算；最终逻辑配额由提交事务检查。
  const physicalBytes = bytes * 2
  const disk = await statfs(LIBRARY_FILE_ROOT)
  if (Number(disk.bavail) * Number(disk.bsize) - reservedUploadBytes - physicalBytes < LIBRARY_FILE_DISK_WATERMARK_BYTES) {
    throw httpError('磁盘空间不足，请释放空间后重试', 507)
  }
  reservedUploadBytes += physicalBytes
  let released = false
  return () => { if (!released) { released = true; reservedUploadBytes -= physicalBytes } }
}

export async function assertLibraryQuota(conn, additionalBytes) {
  if (LIBRARY_FILE_QUOTA_BYTES && await libraryStoredBytes(conn) + additionalBytes > LIBRARY_FILE_QUOTA_BYTES) {
    throw httpError('文件库容量配额不足', 413)
  }
}

export async function storeLibraryFileFromPath(sourcePath, { name = 'file', maxBytes = LIBRARY_FILE_MAX_BYTES } = {}) {
  const info = await stat(sourcePath)
  if (!info.isFile() || info.size > maxBytes) throw httpError('文件超过存储容量限制', 413)
  await mkdir(LIBRARY_FILE_ROOT, { recursive: true })
  const disk = await statfs(LIBRARY_FILE_ROOT)
  if (Number(disk.bavail) * Number(disk.bsize) - info.size < LIBRARY_FILE_DISK_WATERMARK_BYTES) throw httpError('磁盘空间不足，原文件预览处理已停止', 507)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(sourcePath)) hash.update(chunk)
  const sha256 = hash.digest('hex')
  const directory = randomUUID()
  const extension = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12)
  const filePath = `uploads/library-files/${directory}/original${extension || '.bin'}`
  const destination = resolveLibraryFilePath(filePath)
  await mkdir(path.dirname(destination), { recursive: true })
  const temporary = `${destination}.pending`
  try { await copyFile(sourcePath, temporary); await rename(temporary, destination) }
  catch (error) { await unlink(temporary).catch(() => undefined); throw error }
  return { filePath, size: info.size, sha256 }
}

export function libraryFileRowToDto(row) {
  return {
    id: Number(row.id), groupId: Number(row.group_id), name: row.file_name, fileName: row.file_name,
    mimeType: row.mime_type, size: Number(row.file_size), fileSize: Number(row.file_size),
    sha256: row.content_hash, contentHash: row.content_hash, relativePath: row.relative_path,
    previewKind: row.preview_kind, previewStatus: row.preview_status, previewError: row.preview_error || '',
    createdAt: row.created_at, updatedAt: row.updated_at, deletedAt: row.deleted_at ?? null, revision: Number(row.revision),
  }
}

export function libraryPreviewTicket(fileId) {
  const claim = `${Number(fileId)}.${Date.now() + previewTicketTtlMs}`
  return `${claim}.${createHmac('sha256', previewSecret).update(claim).digest('base64url')}`
}

export function libraryTicketAllowsRequest(url) {
  const match = /^\/api\/library-files\/(\d+)\//.exec(url.pathname)
  const [id, expires, signature, extra] = `${url.searchParams.get('ticket') || ''}`.split('.')
  if (!match || extra || Number(id) !== Number(match[1]) || !Number.isFinite(Number(expires)) || Number(expires) < Date.now()
    || Number(expires) > Date.now() + previewTicketTtlMs || !signature) return false
  const expected = createHmac('sha256', previewSecret).update(`${id}.${expires}`).digest('base64url')
  const suppliedBuffer = Buffer.from(signature)
  const expectedBuffer = Buffer.from(expected)
  return suppliedBuffer.length === expectedBuffer.length && timingSafeEqual(suppliedBuffer, expectedBuffer)
}

export function libraryResourceUrl(fileId, relativePath, ticket = '') {
  const encoded = safeLibraryRelativePath(relativePath).split('/').map(encodeURIComponent).join('/')
  return `/api/library-files/${Number(fileId)}/package/${encoded}${ticket ? `?ticket=${encodeURIComponent(ticket)}` : ''}`
}

export function libraryResourceRowToDto(row, ticket = '') {
  return { id: Number(row.id), fileId: Number(row.file_id), parentFileId: Number(row.file_id), role: row.role,
    relativePath: row.relative_path, name: row.file_name, fileName: row.file_name, mimeType: row.mime_type,
    size: Number(row.file_size), fileSize: Number(row.file_size), sha256: row.content_hash,
    url: `/api/library-files/${Number(row.file_id)}/resources/${Number(row.id)}${ticket ? `?ticket=${encodeURIComponent(ticket)}` : ''}` }
}

export function parseLibraryRange(value, size) {
  if (!value) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || !size || !match[1] && !match[2]) return false
  let start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  let end = match[1] ? (match[2] ? Number(match[2]) : size - 1) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start
    || !match[1] && Number(match[2]) <= 0) return false
  end = Math.min(end, size - 1)
  return { start, end }
}

export function rewriteLibrarySnapshot(content, row, url, html = true, local = false) {
  const ticket = url.searchParams.get('ticket') || libraryPreviewTicket(row.file_id)
  const resolve = libraryReadingUrlResolver(row, row.resources || [], ticket, local)
  return html ? transformLibraryHtml(content, resolve) : transformLibraryCss(content, resolve)
}

export async function serveLibraryFile(req, res, url, { withConfiguredConn, sendJson, securityHeaders = {} }) {
  const match = /^\/api\/library-files\/(\d+)\/(original|preview|reading|resources\/(\d+)|package\/(.+))$/.exec(url.pathname)
  if (!match) return false
  const id = Number(match[1])
  const responseCors = res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin, 'access-control-allow-credentials': 'true' } : {}
  const reading = match[2] === 'reading' ? url.searchParams.get('format') || 'native' : url.searchParams.get('reading')
  const local = reading === 'local' || url.searchParams.get('local') === '1'
  const lookup = await withConfiguredConn(async (conn) => {
    const [[file]] = await conn.execute(`SELECT f.id, f.file_name, f.relative_path, f.mime_type, f.file_size,
      f.content_hash, f.file_path, f.preview_path FROM library_files f INNER JOIN material_groups g ON g.id = f.group_id
      WHERE f.id = ? AND f.deleted_at IS NULL AND ${materialFileGroupSql()} LIMIT 1`, [id])
    if (!file) return null
    let metadata = {}
    let metadataLoaded = false
    const loadMetadata = async () => {
      if (metadataLoaded) return
      const [[row]] = await conn.execute('SELECT metadata_json FROM library_files WHERE id = ? LIMIT 1', [id])
      try { metadata = JSON.parse(row?.metadata_json || '{}') } catch { metadata = {} }
      metadataLoaded = true
    }
    // 二进制交付无需上传回执和阅读索引；只有转换正文时才读大元数据。
    if (reading === 'native') await loadMetadata()
    let resource
    if (match[2] === 'original') resource = { ...file, file_id: id, role: 'original' }
    else {
      let rows
      if (match[2] === 'reading' && reading === 'native' && metadata.readingRelativePath) [rows] = await conn.execute('SELECT * FROM library_file_resources WHERE file_id = ? AND relative_path = ? AND role = ? LIMIT 1', [id, metadata.readingRelativePath, 'preview'])
      else if (['preview', 'reading'].includes(match[2]) && file.preview_path) [rows] = await conn.execute('SELECT * FROM library_file_resources WHERE file_id = ? AND file_path = ? LIMIT 1', [id, file.preview_path])
      else if (['preview', 'reading'].includes(match[2])) resource = { ...file, file_id: id, role: 'original' }
      else if (match[3]) [rows] = await conn.execute('SELECT * FROM library_file_resources WHERE file_id = ? AND id = ? LIMIT 1', [id, Number(match[3])])
      else {
        let resourcePath
        try { resourcePath = safeLibraryRelativePath(decodeURIComponent(match[4])) } catch { return null }
        [rows] = await conn.execute(`SELECT * FROM library_file_resources WHERE file_id = ? AND path_hash = ?
          ORDER BY CASE role WHEN 'snapshot' THEN 0 WHEN 'resource' THEN 1 ELSE 2 END LIMIT 1`, [id, createHash('sha256').update(resourcePath).digest('hex')])
      }
      resource ||= rows?.[0]
    }
    if (!resource) return null
    let resources = []
    if (reading === 'native' || local || ['text/html', 'text/css'].includes(resource.mime_type)) {
      await loadMetadata()
      ;[resources] = await conn.query('SELECT id, role, relative_path FROM library_file_resources WHERE file_id = ? ORDER BY id ASC', [id])
    }
    return { ...resource, resources, metadata, resource_links: metadata.resourceLinks || {}, source_url: metadata.resourceSources?.[resource.relative_path] }
  })
  if (res.destroyed || res.writableEnded) return true
  if (!lookup) { sendJson(res, 404, { error: '文件不存在或已删除' }); return true }
  const absolute = resolveLibraryFilePath(lookup.file_path)
  let info
  try { info = await stat(absolute); if (!info.isFile()) throw new Error('not a file') }
  catch { sendJson(res, 404, { error: '原文件或预览资源缺失' }); return true }
  if (res.destroyed || res.writableEnded) return true
  const render = async (source, mode, ticket) => {
    const controller = new AbortController()
    const close = () => controller.abort(new Error('文件阅读已取消'))
    res.once('close', close)
    try {
      if (res.destroyed || res.writableEnded) { close(); controller.signal.throwIfAborted() }
      return await renderLibraryReading({ source, mode, mimeType: lookup.mime_type, row: {
        file_id: lookup.file_id, relative_path: lookup.relative_path, resource_links: lookup.resource_links, source_url: lookup.source_url,
      }, resources: lookup.resources, ticket, local }, { signal: controller.signal })
    } finally { res.off('close', close) }
  }
  if (reading && !['native', 'local', 'text', 'html'].includes(reading)) { sendJson(res, 400, { error: '阅读格式无效' }); return true }
  if (reading && !/^(?:text\/|application\/(?:json|xml))/.test(lookup.mime_type)) { sendJson(res, 415, { error: '此格式没有文本阅读副本，请下载原件或添加快照' }); return true }
  if (reading === 'text') {
    try {
      const text = Buffer.from(await readLibraryText(absolute))
      res.writeHead(200, { ...securityHeaders, ...responseCors, 'content-type': 'text/plain; charset=utf-8', 'content-length': String(text.length), 'cache-control': 'private, no-store' })
      res.end(req.method === 'HEAD' ? undefined : text)
    } catch (error) { sendJson(res, error.statusCode || 500, { error: error.message }) }
    return true
  }
  if (reading === 'native') {
    try {
      const source = await readLibraryText(absolute)
      const ticket = url.searchParams.get('ticket') || libraryPreviewTicket(id)
      const document = await render(source, 'native', ticket)
      if (res.destroyed || res.writableEnded) return true
      if (lookup.relative_path === lookup.metadata?.readingRelativePath && lookup.metadata.documentOutline) document.outline = lookup.metadata.documentOutline
      const body = { ...document, resourcePath: lookup.relative_path, textEncoding: LIBRARY_FILE_TEXT_ENCODING, textMaxBytes: LIBRARY_FILE_TEXT_MAX_BYTES }
      if (req.method === 'HEAD') { res.writeHead(200, { ...securityHeaders, ...responseCors, 'content-type': 'application/json', 'cache-control': 'private, no-store' }); res.end() }
      else sendJson(res, 200, body)
    } catch (error) { sendJson(res, error.statusCode || 500, { error: error.message }) }
    return true
  }
  const inlineHtml = (lookup.mime_type === 'text/html' || reading === 'local' && lookup.mime_type === 'text/markdown') && (lookup.role !== 'original' || ['local', 'html'].includes(reading)) && url.searchParams.get('download') !== '1'
  const inlineCss = lookup.mime_type === 'text/css' && (lookup.role !== 'original' || local) && url.searchParams.get('download') !== '1'
  const transformedSnapshot = inlineHtml || inlineCss
  const etag = `"${lookup.content_hash}-${transformedSnapshot ? 'sandbox' : info.size}"`
  const headers = { ...securityHeaders,
    'content-type': inlineHtml ? 'text/html; charset=utf-8' : inlineCss ? 'text/css; charset=utf-8' : lookup.mime_type, 'content-length': String(info.size), 'accept-ranges': 'bytes',
    'cache-control': transformedSnapshot ? 'private, no-store' : 'private, max-age=300', etag,
    'last-modified': info.mtime.toUTCString(), 'x-content-type-options': 'nosniff',
    ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin, 'access-control-allow-credentials': 'true' } : {}),
    'access-control-expose-headers': 'content-length, content-range, accept-ranges, etag, x-request-id',
    ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
  }
  const safeInline = /^(?:image\/(?:jpeg|png|gif|webp|avif|bmp|x-icon)|audio\/|video\/|font\/|text\/(?:plain|markdown|css)|application\/pdf)/.test(lookup.mime_type)
  if (url.searchParams.get('download') === '1' || !safeInline && !inlineHtml) {
    headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(lookup.file_name)}`
  }
  if (transformedSnapshot) {
    if (info.size > LIBRARY_FILE_TEXT_MAX_BYTES) { sendJson(res, 413, { error: '快照超过预览文本预算，请下载原文件' }); return true }
    let transformed
    try {
      const source = await readLibraryText(absolute)
      transformed = Buffer.from(await render(source, inlineHtml ? 'html' : 'css', url.searchParams.get('ticket') || libraryPreviewTicket(id)))
      if (res.destroyed || res.writableEnded) return true
    } catch (error) { sendJson(res, error.statusCode || 500, { error: error.message }); return true }
    headers['content-length'] = String(transformed.length)
    headers['content-security-policy'] = "sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; media-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'none'; frame-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'"
    res.writeHead(200, headers); res.end(req.method === 'HEAD' ? undefined : transformed); return true
  }
  if (req.headers['if-none-match'] === etag && !req.headers.range) { res.writeHead(304, headers); res.end(); return true }
  const ifRange = req.headers['if-range']
  const canRange = !ifRange || ifRange === etag || Date.parse(ifRange) >= Math.trunc(info.mtimeMs / 1000) * 1000
  const range = canRange ? parseLibraryRange(req.headers.range, info.size) : null
  if (range === false) { res.writeHead(416, { ...headers, 'content-range': `bytes */${info.size}`, 'content-length': '0' }); res.end(); return true }
  if (range) { headers['content-range'] = `bytes ${range.start}-${range.end}/${info.size}`; headers['content-length'] = String(range.end - range.start + 1) }
  res.writeHead(range ? 206 : 200, headers)
  if (req.method === 'HEAD') { res.end(); return true }
  if (res.destroyed || res.writableEnded) return true
  const stream = createReadStream(absolute, range || {})
  const close = () => stream.destroy()
  res.once('close', close)
  try { await pipeline(stream, res) } catch { if (!res.destroyed) res.destroy() }
  finally { res.off('close', close) }
  return true
}