import { lookup } from 'node:dns/promises'
import { request as requestHttp } from 'node:http'
import { request as requestHttps } from 'node:https'
import net from 'node:net'
import { isPrivateNetworkAddress, normalizeWebDocumentUrl } from './web-document.mjs'
import { LIBRARY_FILE_EXTERNAL_MAX_BYTES, LIBRARY_FILE_EXTERNAL_TIMEOUT_MS } from './library-file-config.mjs'

// 中文注释：归档外链沿用已有公网地址判定，并把 DNS 结果固定到实际连接，防止重定向与 DNS 重绑定访问内网。
export async function fetchLibraryExternalResource(value, options = {}) {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? LIBRARY_FILE_EXTERNAL_TIMEOUT_MS)
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout
  const maxBytes = options.maxBytes ?? LIBRARY_FILE_EXTERNAL_MAX_BYTES
  let url = normalizeWebDocumentUrl(value)
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    signal.throwIfAborted()
    const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
    const addresses = net.isIP(hostname) ? [{ address: hostname, family: net.isIP(hostname) }]
      : await Promise.race([lookup(hostname, { all: true, verbatim: true }), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))])
    if (!addresses.length || addresses.some((entry) => isPrivateNetworkAddress(entry.address))) throw new Error('外链资源不能访问本机或内网')
    const response = await new Promise((resolve, reject) => {
      const request = (url.protocol === 'https:' ? requestHttps : requestHttp)(url, {
        signal, headers: { 'accept-encoding': 'identity', 'user-agent': 'ShicaiFileLibrary/1.0' },
        lookup: (_hostname, config, callback) => config?.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family),
      }, resolve)
      request.once('error', reject)
      request.end()
    })
    if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
      response.destroy()
      url = normalizeWebDocumentUrl(new URL(response.headers.location, url).href)
      continue
    }
    if (response.statusCode < 200 || response.statusCode >= 300) { response.destroy(); throw new Error(`外链资源返回 HTTP ${response.statusCode}`) }
    if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') { response.destroy(); throw new Error('外链资源返回不支持的压缩编码') }
    const parts = []
    let size = 0
    for await (const chunk of response) {
      size += chunk.length
      if (size > maxBytes) { response.destroy(); throw new Error('外链资源超过归档容量预算') }
      parts.push(chunk)
    }
    return { buffer: Buffer.concat(parts), mimeType: `${response.headers['content-type'] || 'application/octet-stream'}`.split(';')[0].slice(0, 120), finalUrl: url.href }
  }
  throw new Error('外链资源重定向次数过多')
}