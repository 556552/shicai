import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { httpError } from '../utils/errors.mjs'
import { isPathInside } from '../utils/paths.mjs'
import {
  HASHED_ASSET_PATH_PATTERN,
  MAX_JSON_BODY_BYTES,
  SECURITY_HEADERS,
  distDir,
  mimeTypes,
} from './config.mjs'

function sendJson(res, statusCode, body) {
  if (res.destroyed || res.writableEnded) return
  if (res.headersSent) {
    res.end()
    return
  }
  try {
    res.writeHead(statusCode, {
      ...SECURITY_HEADERS,
      'content-type': 'application/json;charset=utf-8',
      'cache-control': 'no-store',
      ...(res.corsOrigin ? { 'access-control-allow-origin': res.corsOrigin } : {}),
      ...(res.corsOrigin && res.corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type, last-event-id, x-access-token, x-analytics-id, x-client-id, x-request-id, x-session-id',
      'access-control-expose-headers': 'x-request-id',
      ...(res.requestId ? { 'x-request-id': res.requestId } : {}),
      ...(res.extraHeaders ?? {}),
    })
    const responseBody =
      body && typeof body === 'object' && !Array.isArray(body)
        ? { ...body, requestId: res.requestId }
        : body
    res.end(JSON.stringify(responseBody))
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

function pipeFileResponse(filePath, res) {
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

async function readJsonBody(req, limitBytes = MAX_JSON_BODY_BYTES) {
  const body = await readLimitedBody(req, limitBytes)
  if (!body.length) return {}
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    throw httpError('请求 JSON 格式不正确', 400)
  }
}

async function readRawBody(req, limitBytes) {
  return readLimitedBody(req, limitBytes)
}

async function resolveHashedAssetFallback(normalized) {
  const match = normalized.match(HASHED_ASSET_PATH_PATTERN)
  if (!match) return null

  const [, prefix, extension] = match
  const assetsDir = path.join(distDir, 'assets')
  let entries
  try {
    entries = await readdir(assetsDir, { withFileTypes: true })
  } catch {
    return null
  }

  const candidates = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith(prefix) || !entry.name.endsWith(`.${extension}`)) {
      continue
    }
    const candidatePath = path.join(assetsDir, entry.name)
    try {
      const candidateStat = await stat(candidatePath)
      if (candidateStat.isFile()) candidates.push({ filePath: candidatePath, mtimeMs: candidateStat.mtimeMs })
    } catch {
      // A rebuild can replace files while the LAN server is running.
    }
  }

  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs)
  return candidates[0]?.filePath ?? null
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

  let actualFilePath = filePath
  let usedHashedAssetFallback = false
  try {
    let fileStat
    try {
      fileStat = await stat(actualFilePath)
      if (!fileStat.isFile()) throw new Error('not a file')
    } catch (error) {
      const fallbackPath = normalized.startsWith('assets/') ? await resolveHashedAssetFallback(normalized) : null
      if (!fallbackPath) throw error
      actualFilePath = fallbackPath
      usedHashedAssetFallback = true
      fileStat = await stat(actualFilePath)
      if (!fileStat.isFile()) throw new Error('not a file', { cause: error })
    }

    const cacheControl =
      usedHashedAssetFallback || normalized === 'index.html' || normalized === 'sw.js' || normalized === 'build-info.json'
        ? 'no-store'
        : normalized.startsWith('assets/')
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600'

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'content-type': mimeTypes.get(path.extname(actualFilePath)) ?? 'application/octet-stream',
      'cache-control': cacheControl,
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    pipeFileResponse(actualFilePath, res)
  } catch {
    if (normalized.startsWith('assets/')) {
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
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'content-type': 'text/html;charset=utf-8',
        'cache-control': 'no-store',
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
  lanUrls,
  readJsonBody,
  readRawBody,
  sendBinary,
  sendJson,
  serveStatic,
}
