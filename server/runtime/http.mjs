import { setImmediate as yieldTurn } from 'node:timers/promises'
import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { jsonBodyAdmission } from './json-body-admission.mjs'
import { parseJsonBody } from './json-parse.mjs'
import { serializeJson } from './json-stream.mjs'
import { createGzip } from 'node:zlib'
import { httpError } from '../utils/errors.mjs'
import { isPathInside } from '../utils/paths.mjs'
import {
  MAX_JSON_BODY_BYTES,
  SECURITY_HEADERS,
  distDir,
  mimeTypes,
} from './config.mjs'

const MIN_COMPRESSIBLE_JSON_BYTES = 8 * 1024
const immutableFileStats = new Map()

async function staticFileStat(filePath, immutable = false) {
  if (!immutable) return stat(filePath)
  let cached = immutableFileStats.get(filePath)
  if (!cached) {
    cached = stat(filePath).catch((error) => {
      immutableFileStats.delete(filePath)
      throw error
    })
    immutableFileStats.set(filePath, cached)
  }
  return cached
}

function acceptedEncodingQuality(header, targetEncoding) {
  let wildcardQuality = 0
  for (const rawEntry of `${header ?? ''}`.toLowerCase().split(',')) {
    const [name, ...parameters] = rawEntry.trim().split(';')
    if (!name) continue
    const qualityParameter = parameters.find((value) => value.trim().startsWith('q='))
    const parsedQuality = qualityParameter ? Number(qualityParameter.trim().slice(2)) : 1
    const quality = Number.isFinite(parsedQuality) ? Math.max(0, Math.min(1, parsedQuality)) : 0
    if (name === targetEncoding) return quality
    if (name === '*') wildcardQuality = quality
  }
  return wildcardQuality
}

function sendJson(res, statusCode, body) {
  if (res.destroyed || res.writableEnded) return
  if (res.headersSent) {
    res.end()
    return
  }
  try {
    const headers = {
      ...SECURITY_HEADERS,
      'content-type': 'application/json;charset=utf-8',
      'cache-control': 'no-store',
      ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
      ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type, last-event-id, x-access-token, x-analytics-id, x-client-id, x-import-asset-index, x-import-batch, x-import-client-item-id, x-import-file-name, x-import-file-size, x-import-mime-type, x-import-session-id, x-import-thumbnail-mime-type, x-import-thumbnail-size, x-offline-scope, x-offline-start, x-request-id, x-response-mode, x-session-id',
      'access-control-expose-headers': 'x-request-id',
      ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
      ...(res.extraHeaders ?? {}),
    }
    const responseBody =
      body && typeof body === 'object' && !Array.isArray(body)
        ? { ...body, requestId: res.requestId }
        : body
    const controller = new AbortController()
    const payload = serializeJson(responseBody, { signal: controller.signal })
    const streaming = !Buffer.isBuffer(payload)
    const shouldCompress =
      !res.skipDynamicCompression &&
      (streaming || payload.length >= MIN_COMPRESSIBLE_JSON_BYTES) &&
      acceptedEncodingQuality(res.requestAcceptEncoding, 'gzip') > 0
    if (!shouldCompress && !streaming) {
      res.writeHead(statusCode, { ...headers, 'content-length': payload.length })
      res.end(payload)
      return
    }
    if (streaming) {
      const source = Readable.from(payload)
      const compressor = shouldCompress ? createGzip({ level: 6 }) : null
      const close = () => { controller.abort(); source.destroy(); compressor?.destroy() }
      res.once('close', close)
      res.once('finish', () => res.off('close', close))
      source.on('error', (error) => { if (!res.destroyed) res.destroy(error) })
      compressor?.on('error', (error) => { if (!res.destroyed) res.destroy(error) })
      res.writeHead(statusCode, { ...headers, ...(compressor ? { 'content-encoding': 'gzip', vary: 'Accept-Encoding' } : {}) })
      if (compressor) source.pipe(compressor).pipe(res)
      else source.pipe(res)
      return
    }
    // 中文注释：动态大 JSON 用流式 gzip，不再同时保留完整原文和压缩结果 Buffer。
    res.writeHead(statusCode, { ...headers, 'content-encoding': 'gzip', vary: 'Accept-Encoding' })
    const compressor = createGzip({ level: 6 })
    // 客户端断开后停止压缩，释放背压下仍持有的 JSON Buffer 与 zlib 资源。
    const closeCompressor = () => compressor.destroy()
    res.once('close', closeCompressor)
    compressor.once('close', () => res.off('close', closeCompressor))
    compressor.on('error', (error) => {
      if (!res.destroyed) res.destroy(error)
    })
    compressor.pipe(res)
    compressor.end(payload)
  } catch (error) {
    if (!res.destroyed) res.destroy(error instanceof Error ? error : undefined)
  }
}

function sendBinary(res, statusCode, body, headers = {}) {
  if (res.destroyed || res.writableEnded) return
  if (res.headersSent) {
    res.end(body)
    return
  }
  try {
    res.writeHead(statusCode, {
      ...SECURITY_HEADERS,
      ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
      ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
      'access-control-expose-headers': 'content-disposition, x-backup-asset-bytes, x-backup-warning-count, x-request-id',
      ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
      ...(res.extraHeaders ?? {}),
      ...headers,
    })
    res.end(body)
  } catch (error) {
    if (!res.destroyed) res.destroy(error instanceof Error ? error : undefined)
  }
}

async function sendFile(res, statusCode, filePath, headers = {}) {
  if (res.destroyed || res.writableEnded) return
  const fileStat = await stat(filePath)
  if (res.destroyed || res.writableEnded) return
  if (!fileStat.isFile()) throw new Error('响应文件不存在')
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
    ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
    'access-control-expose-headers': 'content-disposition, x-backup-asset-bytes, x-backup-warning-count, x-request-id',
    'content-length': String(fileStat.size),
    ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
    ...(res.extraHeaders ?? {}),
    ...headers,
  })
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath)
    let settled = false
    let responseDone = false
    let sourceClosed = false
    let failure = null
    const settle = () => {
      if (settled || !sourceClosed || !responseDone && !failure) return
      settled = true
      res.off('close', onResponseDone)
      res.off('error', onResponseError)
      res.off('finish', onResponseDone)
      stream.off('error', onError)
      stream.off('close', onSourceClose)
      if (failure) reject(failure)
      else resolve()
    }
    // 断连后的 open/read 仍可能返回错误；等源流关闭后才移除监听并允许调用方清理临时文件。
    const onResponseDone = () => {
      responseDone = true
      if (!stream.destroyed) stream.destroy()
      settle()
    }
    const onError = (error) => { failure ??= error; settle() }
    const onSourceClose = () => { sourceClosed = true; settle() }
    const onResponseError = (error) => {
      failure ??= error
      onResponseDone()
    }
    res.once('close', onResponseDone)
    res.once('error', onResponseError)
    res.once('finish', onResponseDone)
    stream.once('error', onError)
    stream.once('close', onSourceClose)
    stream.pipe(res)
  })
}

function pipeFileResponse(filePath, res) {
  if (res.destroyed || res.writableEnded) return
  const stream = createReadStream(filePath)
  const closeStream = () => {
    if (!res.writableEnded && !stream.destroyed) stream.destroy()
  }
  res.once('close', closeStream)
  stream.on('error', () => {
    res.off('close', closeStream)
    if (res.destroyed || res.writableEnded) return
    if (!res.headersSent) {
      res.writeHead(404, {
        ...SECURITY_HEADERS,
        'content-type': 'text/plain;charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end('Not Found')
      return
    }
    res.destroy()
  })
  stream.on('end', () => res.off('close', closeStream))
  stream.pipe(res)
}

async function readLimitedBody(req, limitBytes) {
  const header = req.headers['content-length']
  const contentLength = Number(Array.isArray(header) ? header[0] : header ?? 0)
  if (Number.isFinite(contentLength) && contentLength > limitBytes) {
    throw httpError('请求内容过大', 413)
  }

  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limitBytes) throw httpError('请求内容过大', 413)
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

async function readJsonBody(req, limitBytes = MAX_JSON_BODY_BYTES, response) {
  const header = req.headers['content-length']
  const contentLength = Number(Array.isArray(header) ? header[0] : header ?? 0)
  if (Number.isFinite(contentLength) && contentLength > limitBytes) throw httpError('请求内容过大', 413)
  const admission = jsonBodyAdmission.reserve(Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0)
  const controller = new AbortController()
  let completed = false
  const release = () => {
    admission.release()
    controller.abort()
    req.off?.('aborted', release)
    response?.off('close', release)
    response?.off('finish', release)
  }
  req.once?.('aborted', release)
  response?.once('close', release)
  response?.once('finish', release)
  const chunks = []
  let bytesSinceYield = 0
  let size = 0
  let owned = null
  let used = 0
  let capacity = Math.max(1, Math.floor(Math.min(256 * 1024, limitBytes, contentLength > 0 ? contentLength : 8192)))
  try {
    // 独占缓冲块可转移给Worker；大请求的UTF-8解码、合并和JSON解析均离开请求线程。
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limitBytes) throw httpError('请求内容过大', 413)
      admission.grow(size)
      controller.signal.throwIfAborted()
      // 合并网络小分片，避免每个字节都分配一个可转移对象，放大堆和postMessage开销。
      for (let offset = 0; offset < buffer.length;) {
        if (!owned) {
          owned = new Uint8Array(capacity)
          chunks.push(owned)
          used = 0
          capacity = Math.min(256 * 1024, capacity * 2)
        }
        const length = Math.min(buffer.length - offset, owned.length - used)
        owned.set(buffer.subarray(offset, offset + length), used)
        used += length
        offset += length
        bytesSinceYield += length
        if (used === owned.length) owned = null
        if (bytesSinceYield >= 1024 * 1024) { bytesSinceYield = 0; await yieldTurn(undefined, { signal: controller.signal }) }
      }
    }
    if (owned) chunks[chunks.length - 1] = owned.subarray(0, used)
    const parsed = await parseJsonBody(chunks, size, controller.signal)
    completed = true
    return parsed
  } catch (error) {
    if (error?.statusCode || controller.signal.aborted) throw error
    throw httpError('请求 JSON 格式不正确', 400)
  } finally { if (!completed || !response) release() }
}

async function readRawBody(req, limitBytes) {
  return readLimitedBody(req, limitBytes)
}

async function readRawBodyToFile(req, limitBytes, filePath) {
  const header = req.headers['content-length']
  const contentLength = Number(Array.isArray(header) ? header[0] : header ?? 0)
  if (Number.isFinite(contentLength) && contentLength > limitBytes) throw httpError('请求内容过大', 413)
  const handle = await open(filePath, 'w', 0o600)
  let size = 0
  try {
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limitBytes) throw httpError('请求内容过大', 413)
      let written = 0
      while (written < buffer.length) {
        const result = await handle.write(buffer, written, buffer.length - written)
        if (!result.bytesWritten) throw new Error('上传文件写入失败')
        written += result.bytesWritten
      }
    }
    await handle.sync()
    return size
  } finally {
    await handle.close()
  }
}

async function readRawBodyPartsToFiles(req, parts, limitBytes) {
  const expectedSize = parts.reduce((sum, part) => sum + part.size, 0)
  if (expectedSize <= 0 || expectedSize > limitBytes) throw httpError('请求内容过大', 413)
  const header = req.headers['content-length']
  const contentLength = Number(Array.isArray(header) ? header[0] : header ?? 0)
  if (Number.isFinite(contentLength) && contentLength > 0 && contentLength !== expectedSize) {
    throw httpError('二进制导入长度不一致', 400)
  }
  const handles = []
  try {
    for (const part of parts) handles.push(await open(part.filePath, 'w', 0o600))
  } catch (error) {
    await Promise.allSettled(handles.map((handle) => handle.close()))
    throw error
  }
  let partIndex = 0
  let partOffset = 0
  let received = 0
  try {
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      received += buffer.length
      if (received > expectedSize) throw httpError('二进制导入长度不一致', 400)
      let chunkOffset = 0
      while (chunkOffset < buffer.length && partIndex < parts.length) {
        const writable = Math.min(buffer.length - chunkOffset, parts[partIndex].size - partOffset)
        let written = 0
        while (written < writable) {
          const result = await handles[partIndex].write(
            buffer,
            chunkOffset + written,
            writable - written,
          )
          if (!result.bytesWritten) throw new Error('上传文件写入失败')
          written += result.bytesWritten
        }
        chunkOffset += writable
        partOffset += writable
        if (partOffset === parts[partIndex].size) {
          await handles[partIndex].sync()
          partIndex += 1
          partOffset = 0
        }
      }
    }
    if (received !== expectedSize || partIndex !== parts.length) throw httpError('二进制导入长度不一致', 400)
    return received
  } finally {
    await Promise.allSettled(handles.map((handle) => handle.close()))
  }
}

async function compressedFileVariant(req, filePath, immutable = false) {
  const candidates = [['br', '.br'], ['gzip', '.gz']]
    .map(([encoding, suffix]) => ({ encoding, suffix, quality: acceptedEncodingQuality(req.headers['accept-encoding'], encoding) }))
    .filter((candidate) => candidate.quality > 0)
    .sort((left, right) => right.quality - left.quality || (left.encoding === 'br' ? -1 : 1))
  for (const { encoding, suffix } of candidates) {
    const candidate = `${filePath}${suffix}`
    try {
      const fileStat = await staticFileStat(candidate, immutable)
      if (fileStat.isFile()) return { encoding, filePath: candidate, fileStat }
    } catch {
      // 预压缩文件是可选产物；不存在时回退原文件。
    }
  }
  return { encoding: '', filePath, fileStat: await staticFileStat(filePath, immutable) }
}

const WELL_KNOWN_STATIC_PATHS = new Set([
  'robots.txt',
  'favicon.ico',
  'favicon.svg',
  'apple-touch-icon.png',
  'apple-touch-icon-precomposed.png',
  'manifest.webmanifest',
  'manifest.json',
  'sitemap.xml',
  'browserconfig.xml',
])

const STATIC_FILE_ALIASES = new Map([
  ['favicon.ico', ['brand-mark.svg', 'favicon.svg', 'pwa-256.png', 'pwa-192.png']],
])

function shouldFallbackMissingStaticToSpa(normalized) {
  if (!normalized || normalized === 'index.html') return false
  if (normalized.startsWith('assets/') || normalized.startsWith('.well-known/')) return false
  if (WELL_KNOWN_STATIC_PATHS.has(normalized)) return false
  return !/^[^/]+\.(txt|xml|ico|webmanifest|json|png|jpe?g|webp|gif|svg|woff2?)$/i.test(normalized)
}

function staticFileAliases(normalized) {
  return STATIC_FILE_ALIASES.get(normalized) ?? []
}

async function serveStatic(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
  const requestedPath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)
  const normalized = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]/, '')
  const filePath = path.join(distDir, normalized)

  if (!isPathInside(distDir, filePath)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }

  try {
    const immutable = normalized.startsWith('assets/')
    const fileStat = await staticFileStat(filePath, immutable)
    if (!fileStat.isFile()) throw new Error('not a file')
    const selected = await compressedFileVariant(req, filePath, immutable)
    if (res.destroyed || res.writableEnded) return

    const cacheControl =
      normalized === 'index.html' || normalized === 'sw.js' || normalized === 'build-info.json'
        ? 'no-store'
        : normalized.startsWith('assets/')
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600'

    const entityTag = `W/"${selected.fileStat.size.toString(16)}-${Math.floor(selected.fileStat.mtimeMs).toString(16)}-${selected.encoding || 'raw'}"`
    const headers = {
      ...SECURITY_HEADERS,
      'content-type': mimeTypes.get(path.extname(filePath)) ?? 'application/octet-stream',
      'cache-control': cacheControl,
      'content-length': selected.fileStat.size,
      etag: entityTag,
      'last-modified': selected.fileStat.mtime.toUTCString(),
      ...(selected.encoding ? { 'content-encoding': selected.encoding, vary: 'Accept-Encoding' } : {}),
      ...(normalized.startsWith('assets/') ? { 'x-app-build-id': process.env.APP_BUILD_ID ?? '' } : {}),
    }
    if (`${req.headers['if-none-match'] ?? ''}`.split(',').map((value) => value.trim()).includes(entityTag)) {
      res.writeHead(304, headers)
      res.end()
      return
    }
    res.writeHead(200, headers)
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    pipeFileResponse(selected.filePath, res)
  } catch {
    if (normalized.startsWith('assets/')) {
      res.writeHead(404, {
        ...SECURITY_HEADERS,
        'content-type': 'text/plain;charset=utf-8',
        'cache-control': 'no-store',
        'x-app-build-mismatch': '1',
      })
      res.end('Not Found')
      return
    }

    for (const alias of staticFileAliases(normalized)) {
      const aliasPath = path.join(distDir, alias)
      if (!isPathInside(distDir, aliasPath)) continue
      try {
        const aliasStat = await staticFileStat(aliasPath, false)
        if (!aliasStat.isFile()) continue
        const entityTag = `W/"${aliasStat.size.toString(16)}-${Math.floor(aliasStat.mtimeMs).toString(16)}-alias"`
        const headers = {
          ...SECURITY_HEADERS,
          'content-type': mimeTypes.get(path.extname(aliasPath)) ?? 'application/octet-stream',
          'cache-control': 'public, max-age=3600',
          'content-length': aliasStat.size,
          etag: entityTag,
          'last-modified': aliasStat.mtime.toUTCString(),
        }
        if (`${req.headers['if-none-match'] ?? ''}`.split(',').map((value) => value.trim()).includes(entityTag)) {
          res.writeHead(304, headers)
          res.end()
          return
        }
        res.writeHead(200, headers)
        if (req.method === 'HEAD') {
          res.end()
          return
        }
        pipeFileResponse(aliasPath, res)
        return
      } catch {
        // 中文注释：别名不存在时继续尝试下一个，最后再决定 404 还是回 SPA。
      }
    }

    if (!shouldFallbackMissingStaticToSpa(normalized)) {
      res.writeHead(404, {
        ...SECURITY_HEADERS,
        'content-type': 'text/plain;charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end('Not Found')
      return
    }

    const indexPath = path.join(distDir, 'index.html')
    try {
      const indexStat = await stat(indexPath)
      if (!indexStat.isFile()) throw new Error('not a file')
      const entityTag = `W/"${indexStat.size.toString(16)}-${Math.floor(indexStat.mtimeMs).toString(16)}-raw"`
      const headers = {
        ...SECURITY_HEADERS,
        'content-type': 'text/html;charset=utf-8',
        'cache-control': 'no-store',
        'content-length': indexStat.size,
        etag: entityTag,
        'last-modified': indexStat.mtime.toUTCString(),
      }
      if (`${req.headers['if-none-match'] ?? ''}`.split(',').map((value) => value.trim()).includes(entityTag)) {
        res.writeHead(304, headers)
        res.end()
        return
      }
      res.writeHead(200, {
        ...headers,
      })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      pipeFileResponse(indexPath, res)
    } catch {
      res.writeHead(404)
      res.end('dist not found. Run npm run build first.')
    }
  }
}

function lanUrls(port) {
  const urls = [`http://127.0.0.1:${port}`]
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`)
      }
    }
  }
  return urls
}

export {
  acceptedEncodingQuality,
  compressedFileVariant,
  lanUrls,
  readJsonBody,
  readRawBody,
  readRawBodyPartsToFiles,
  readRawBodyToFile,
  sendBinary,
  sendFile,
  sendJson,
  serveStatic,
  shouldFallbackMissingStaticToSpa,
  staticFileAliases,
}
