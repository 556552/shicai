import { lookup } from 'node:dns/promises'
import { request as requestHttp } from 'node:http'
import { request as requestHttps } from 'node:https'
import net from 'node:net'
import { addAbortSignal } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { parse } from 'parse5'
import {
  WEB_DOCUMENT_FETCH_TIMEOUT_MS,
  WEB_DOCUMENT_ALLOWED_PORTS,
  WEB_DOCUMENT_MAX_BYTES,
  WEB_DOCUMENT_MAX_REDIRECTS,
} from './config.mjs'

const WEB_CONTENT_TYPE_PATTERN = /^(?:text\/(?:html|plain)|application\/xhtml\+xml)\b/i
const BLOCKED_HOST_NAMES = new Set(['localhost', 'localhost.localdomain'])

export async function fetchWebDocument(sourceUrl, options = {}) {
  const requestedUrl = normalizeWebDocumentUrl(sourceUrl)
  const maxBytes = positiveInteger(options.maxBytes, WEB_DOCUMENT_MAX_BYTES)
  const timeoutMs = positiveInteger(options.timeoutMs, WEB_DOCUMENT_FETCH_TIMEOUT_MS)
  const maxRedirects = positiveInteger(options.maxRedirects, WEB_DOCUMENT_MAX_REDIRECTS, true)
  const controller = new AbortController()
  const timeoutError = webDocumentError('网页读取超时', 504)
  let rejectTimeout
  const deadline = new Promise((_, reject) => { rejectTimeout = reject })
  // DNS、所有跳转和解压后的正文共享一个总时限，持续少量发包不能无限延长请求。
  const timer = setTimeout(() => {
    controller.abort(timeoutError)
    rejectTimeout(timeoutError)
  }, timeoutMs)
  timer.unref?.()
  const fetch = async () => {
    let currentUrl = requestedUrl
    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
      const response = await requestWebDocument(currentUrl, {
        maxBytes, signal: controller.signal, lookupHost: options.lookupHost ?? lookup,
        request: options.request,
      })
      if (response.redirectUrl) {
        if (redirectCount >= maxRedirects) throw webDocumentError('网页重定向次数过多', 502)
        currentUrl = normalizeWebDocumentUrl(new URL(response.redirectUrl, currentUrl).href)
        continue
      }
      return {
        url: requestedUrl.href, finalUrl: currentUrl.href,
        contentType: response.contentType, html: response.text, fetchedAt: new Date().toISOString(),
      }
    }
    throw webDocumentError('网页重定向次数过多', 502)
  }
  try {
    return await Promise.race([fetch(), deadline])
  } catch (error) {
    if (controller.signal.aborted) throw timeoutError
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function normalizeWebDocumentUrl(value) {
  let url
  try {
    url = new URL(`${value ?? ''}`.trim())
  } catch {
    throw webDocumentError('请输入完整的 HTTP 或 HTTPS 网页地址')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw webDocumentError('只支持不含账号密码的 HTTP 或 HTTPS 网页地址')
  }
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  if (!WEB_DOCUMENT_ALLOWED_PORTS.has(port)) {
    throw webDocumentError('网页端口不在允许列表中')
  }
  url.hash = ''
  return url
}

export function isPrivateNetworkAddress(value) {
  const address = `${value ?? ''}`.trim().replace(/^\[|\]$/g, '').toLowerCase()
  const version = net.isIP(address)
  if (version === 4) {
    const octets = address.split('.').map(Number)
    const number = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0
    return [
      ['0.0.0.0', 8],
      ['10.0.0.0', 8],
      ['100.64.0.0', 10],
      ['127.0.0.0', 8],
      ['169.254.0.0', 16],
      ['172.16.0.0', 12],
      ['192.0.0.0', 24],
      ['192.0.2.0', 24],
      ['192.168.0.0', 16],
      ['198.18.0.0', 15],
      ['198.51.100.0', 24],
      ['203.0.113.0', 24],
      ['224.0.0.0', 4],
      ['240.0.0.0', 4],
    ].some(([network, prefix]) => ipv4InNetwork(number, network, prefix))
  }
  if (version !== 6) return true
  const embeddedIpv4 = address.includes('.') ? address.slice(address.lastIndexOf(':') + 1) : ''
  if (net.isIP(embeddedIpv4) === 4) return isPrivateNetworkAddress(embeddedIpv4)
  const words = expandedIpv6Words(address)
  if (!words) return true
  if (words.every((word) => word === 0) || words.slice(0, 7).every((word) => word === 0) && words[7] === 1) return true
  if ((words[0] & 0xfe00) === 0xfc00 || (words[0] & 0xffc0) === 0xfe80 || (words[0] & 0xffc0) === 0xfec0) return true
  if ((words[0] & 0xff00) === 0xff00 || words[0] === 0x2001 && words[1] === 0x0db8) return true
  if (words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff) {
    const mapped = ((words[6] << 16) | words[7]) >>> 0
    return isPrivateNetworkAddress([
      mapped >>> 24,
      mapped >>> 16 & 255,
      mapped >>> 8 & 255,
      mapped & 255,
    ].join('.'))
  }
  return false
}

async function requestWebDocument(url, { maxBytes, signal, lookupHost, request: customRequest }) {
  signal.throwIfAborted()
  const addresses = await publicHostAddresses(url.hostname, lookupHost)
  signal.throwIfAborted()
  const request = customRequest ?? (url.protocol === 'https:' ? requestHttps : requestHttp)
  return new Promise((resolve, reject) => {
    const requestHandle = request(url, {
      headers: {
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
        'accept-encoding': 'br,gzip,deflate',
        'user-agent': 'ShicaiDocumentReader/1.0',
      },
      lookup: pinnedLookup(addresses),
      signal,
    }, async (response) => {
      try {
        const statusCode = Number(response.statusCode ?? 0)
        const redirectUrl = headerValue(response.headers.location)
        if (statusCode >= 300 && statusCode < 400 && redirectUrl) {
          response.destroy()
          resolve({ redirectUrl })
          return
        }
        if (statusCode < 200 || statusCode >= 300) {
          response.destroy()
          throw webDocumentError(`网页读取失败（HTTP ${statusCode || '未知'}）`, 502)
        }
        const contentType = headerValue(response.headers['content-type']).trim().toLowerCase()
        if (contentType && !WEB_CONTENT_TYPE_PATTERN.test(contentType)) {
          response.destroy()
          throw webDocumentError(`网址返回的不是可阅读网页（${contentType.split(';')[0]}）`, 415)
        }
        const stream = addAbortSignal(signal, decodedResponseStream(response, headerValue(response.headers['content-encoding'])))
        const buffer = await readLimitedStream(stream, maxBytes)
        resolve({
          redirectUrl: '',
          contentType: contentType || 'text/html',
          text: decodeWebText(buffer, contentType),
        })
      } catch (error) {
        response.destroy()
        requestHandle.destroy()
        reject(error)
      }
    })
    requestHandle.once('error', reject)
    requestHandle.end()
  })
}

async function publicHostAddresses(hostname, lookupHost) {
  const normalized = `${hostname ?? ''}`.trim().toLowerCase().replace(/\.$/, '')
  if (!normalized || BLOCKED_HOST_NAMES.has(normalized) || normalized.endsWith('.localhost')) {
    throw webDocumentError('不能读取本机或内网网页')
  }
  const literalVersion = net.isIP(normalized)
  const addresses = literalVersion
    ? [{ address: normalized, family: literalVersion }]
    : await lookupHost(normalized, { all: true, verbatim: true })
  const unique = [...new Map(addresses.map((entry) => [`${entry.family}:${entry.address}`, entry])).values()]
  if (!unique.length || unique.some((entry) => isPrivateNetworkAddress(entry.address))) {
    throw webDocumentError('不能读取本机或内网网页')
  }
  return unique
}

function pinnedLookup(addresses) {
  return (_hostname, options, callback) => {
    if (options?.all) {
      callback(null, addresses)
      return
    }
    const preferredFamily = Number(options?.family ?? 0)
    const selected = addresses.find((entry) => !preferredFamily || entry.family === preferredFamily) ?? addresses[0]
    callback(null, selected.address, selected.family)
  }
}

function decodedResponseStream(response, encoding) {
  const normalized = `${encoding ?? ''}`.trim().toLowerCase()
  const decoder = normalized === 'gzip' || normalized === 'x-gzip' ? createGunzip()
    : normalized === 'deflate' ? createInflate()
      : normalized === 'br' ? createBrotliDecompress() : null
  if (!decoder) return response
  // pipe 不会自动传递源流错误，断线时也必须结束解压和正文读取。
  response.once('error', (error) => decoder.destroy(error))
  return response.pipe(decoder)
}

async function readLimitedStream(stream, maxBytes) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > maxBytes) {
      stream.destroy()
      throw webDocumentError(`网页正文超过 ${formatBytes(maxBytes)}，请改用本地文件或拆分后导入`, 413)
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

function contentTypeCharset(value) {
  const match = /(?:^|;)\s*charset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^;\s]*))/i.exec(value)
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim()
}

function textDecoder(label) {
  if (!label) return null
  try { return new TextDecoder(label) } catch { return null }
}

function htmlEncodingDecoder(buffer) {
  // 编码声明应位于开头 1024 字节；复用 HTML 解析器，避免把注释、脚本或正文示例当成 meta。
  const document = parse(buffer.subarray(0, 1024).toString('latin1'))
  const head = document.childNodes.find((node) => node.tagName === 'html')?.childNodes.find((node) => node.tagName === 'head')
  for (const node of head?.childNodes ?? []) {
    if (node.tagName !== 'meta') continue
    const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]))
    const charset = attrs.charset ?? (attrs['http-equiv']?.trim().toLowerCase() === 'content-type' ? contentTypeCharset(attrs.content ?? '') : '')
    const decoder = textDecoder(charset.trim().toLowerCase() === 'x-user-defined' ? 'windows-1252' : charset)
    // HTML meta 不能声明 UTF-16 字节流；UTF-16 仅由 BOM 或 HTTP 头指定。
    if (decoder) return decoder.encoding.startsWith('utf-16') ? new TextDecoder('utf-8') : decoder
  }
  return null
}

function decodeWebText(buffer, contentType) {
  // BOM 优先于传输头；没有有效声明时保持既有 UTF-8 默认值，不对整篇正文做编码猜测。
  const bom = buffer[0] === 0xff && buffer[1] === 0xfe ? 'utf-16le'
    : buffer[0] === 0xfe && buffer[1] === 0xff ? 'utf-16be'
      : buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? 'utf-8' : ''
  const decoder = textDecoder(bom) ?? textDecoder(contentTypeCharset(contentType))
    ?? (!contentType || /^(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType) ? htmlEncodingDecoder(buffer) : null)
    ?? new TextDecoder('utf-8')
  return decoder.decode(buffer)
}

function expandedIpv6Words(address) {
  const value = address.split('%')[0]
  const halves = value.split('::')
  if (halves.length > 2) return null
  const parse = (part) => part ? part.split(':').filter(Boolean).map((word) => Number.parseInt(word, 16)) : []
  const left = parse(halves[0])
  const right = parse(halves[1])
  if ([...left, ...right].some((word) => !Number.isFinite(word) || word < 0 || word > 0xffff)) return null
  const missing = 8 - left.length - right.length
  if (halves.length === 1 && missing !== 0 || halves.length === 2 && missing < 1) return null
  return [...left, ...Array.from({ length: Math.max(0, missing) }, () => 0), ...right]
}

function ipv4InNetwork(value, network, prefix) {
  const octets = network.split('.').map(Number)
  const networkValue = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return (value & mask) === (networkValue & mask)
}

function headerValue(value) {
  return `${Array.isArray(value) ? value[0] : value ?? ''}`
}

function positiveInteger(value, fallback, allowZero = false) {
  const number = Number(value)
  return Number.isFinite(number) && (allowZero ? number >= 0 : number > 0) ? Math.floor(number) : fallback
}

function formatBytes(value) {
  return `${Math.ceil(value / (1024 * 1024))} MB`
}

function webDocumentError(message, statusCode = 400) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}
