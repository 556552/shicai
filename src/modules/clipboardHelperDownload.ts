import { backendResourceUrl, fetchBackendResource } from '../backend'
import type { ClipboardHelperRelease, ClipboardHelperReleaseStatus } from './clipboardCollectorTypes'

export const CLIPBOARD_HELPER_MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024
const RELEASE_JSON_MAX_BYTES = 32 * 1024
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** 与本机助手保持相同服务器规则；开发 HTTP 仅允许环回地址，且不携带敏感参数。 */
export function normalizedClipboardHelperServer(value: string) {
  try {
    const url = new URL(value.trim())
    if (url.username || url.password || /[?#]/.test(value) || url.protocol !== 'https:'
      && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase()))) return null
    url.pathname = '/' + url.pathname.replace(/^\/+|\/+$/g, '')
    return url.href.replace(/\/$/, '')
  } catch { return null }
}

async function helperRequest<T>(signal: AbortSignal | undefined, timeoutMs: number, action: (requestSignal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  if (controller.signal.aborted) { signal?.removeEventListener('abort', abort); throw new DOMException('已取消助手下载', 'AbortError') }
  // 即使某个传输或浏览器实现没有及时响应 abort，也及时释放界面操作租约。
  let rejectAbort!: () => void
  const cancelled = new Promise<never>((_, reject) => { rejectAbort = () => reject(new DOMException('已取消助手下载', 'AbortError')) })
  controller.signal.addEventListener('abort', rejectAbort, { once: true })
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
  try { return await Promise.race([action(controller.signal), cancelled]) }
  catch (error) { if (timedOut) throw new Error('等待助手发布或下载超时，请检查连接后重试', { cause: error }); throw error }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); controller.signal.removeEventListener('abort', rejectAbort) }
}

export function validateClipboardHelperReleaseStatus(value: unknown): ClipboardHelperReleaseStatus {
  if (!object(value) || typeof value.available !== 'boolean' || value.reason !== undefined && typeof value.reason !== 'string') throw new Error('助手发布信息不完整，请刷新后重试')
  if (!value.available) return { available: false, reason: typeof value.reason === 'string' ? value.reason.slice(0, 2000) : '尚未发布 Mac 助手安装包' }
  const release = value.release
  if (!object(release) || release.protocolVersion !== 1 || typeof release.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(release.version)
    || typeof release.fileName !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,230}\.zip$/.test(release.fileName)
    || typeof release.byteLength !== 'number' || !Number.isSafeInteger(release.byteLength) || release.byteLength < 1 || release.byteLength > CLIPBOARD_HELPER_MAX_DOWNLOAD_BYTES
    || typeof release.sha256 !== 'string' || !/^[a-f\d]{64}$/i.test(release.sha256)
    || typeof release.serverURL !== 'string' || !normalizedClipboardHelperServer(release.serverURL)
    || typeof release.minimumMacOS !== 'string' || !/^\d+\.\d+(?:\.\d+)?$/.test(release.minimumMacOS) || !Array.isArray(release.architectures) || !release.architectures.length || release.architectures.length > 2
    || release.architectures.some((architecture) => architecture !== 'arm64' && architecture !== 'x86_64') || new Set(release.architectures).size !== release.architectures.length
    || typeof release.distribution !== 'string' || !['notarized', 'development'].includes(release.distribution)) throw new Error('助手发布信息无效或版本不支持，请刷新后重试')
  return { available: true, release: release as ClipboardHelperRelease }
}

async function boundedResponseBytes(response: Response, limit: number, signal?: AbortSignal, expectedBytes?: number) {
  const size = response.headers.get('content-length')
  const encoding = response.headers.get('content-encoding')
  const encodings = encoding === null ? [] : encoding.toLowerCase().split(',').map((value) => value.trim())
  if (encodings.some((value) => !/^[!#$%&'*+.^_`|~a-z\d-]+$/.test(value)) || encodings.includes('identity') && encodings.length > 1) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error('助手响应编码无效，请刷新后重试')
  }
  // fetch 已透明解压 body，编码响应的 Content-Length 描述传输字节；实际正文仍逐块限制并核对 SHA。
  const encoded = encodings.some((value) => value !== 'identity')
  if (size !== null && (!/^\d+$/.test(size) || !Number.isSafeInteger(Number(size)) || Number(size) > limit || !encoded && expectedBytes !== undefined && Number(size) !== expectedBytes)) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error('助手下载长度与发布信息不一致或超过容量限制，请刷新后重试')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new Error('当前浏览器不支持安全读取助手文件，请使用新版浏览器')
  const abort = () => { void reader.cancel().catch(() => undefined) }
  signal?.addEventListener('abort', abort, { once: true })
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      if (signal?.aborted) throw new DOMException('已取消助手下载', 'AbortError')
      const { done, value } = await reader.read()
      if (signal?.aborted) throw new DOMException('已取消助手下载', 'AbortError')
      if (done) break
      total += value.byteLength
      if (total > limit || expectedBytes !== undefined && total > expectedBytes) throw new Error('助手下载超过发布长度或容量限制，已停止读取')
      chunks.push(value)
    }
    if (expectedBytes !== undefined && total !== expectedBytes) throw new Error('助手下载不完整，请重新下载')
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
    return bytes
  } finally {
    signal?.removeEventListener('abort', abort)
    void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export async function loadClipboardHelperRelease(signal?: AbortSignal, apiPrefix = '/api/clipboard-helper') {
  return helperRequest(signal, 15000, async (requestSignal) => {
    const response = await fetchBackendResource(backendResourceUrl(`${apiPrefix}/release`), requestSignal)
    const bytes = await boundedResponseBytes(response, RELEASE_JSON_MAX_BYTES, requestSignal)
    try { return validateClipboardHelperReleaseStatus(JSON.parse(new TextDecoder().decode(bytes))) }
    catch (error) { throw error instanceof SyntaxError ? new Error('助手发布信息不是有效 JSON，请刷新后重试', { cause: error }) : error }
  })
}

/** 校验通过才交给浏览器保存，旧配对文件和网页功能不受缺包或损坏包影响。 */
export async function verifiedClipboardHelperDownload(release: ClipboardHelperRelease, configuredServer: string, signal?: AbortSignal, apiPrefix = '/api/clipboard-helper') {
  validateClipboardHelperReleaseStatus({ available: true, release })
  const server = normalizedClipboardHelperServer(configuredServer)
  if (!server || normalizedClipboardHelperServer(release.serverURL) !== server) throw new Error('安装包配置的服务器与当前工作区不一致，请联系管理员重新发布')
  if (!globalThis.crypto?.subtle) throw new Error('当前浏览器无法校验助手安装包，请通过 HTTPS 或本机 localhost 打开网页后下载')
  return helperRequest(signal, 120000, async (requestSignal) => {
    const response = await fetchBackendResource(backendResourceUrl(`${apiPrefix}/download`), requestSignal)
    const bytes = await boundedResponseBytes(response, CLIPBOARD_HELPER_MAX_DOWNLOAD_BYTES, requestSignal, release.byteLength)
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    if (requestSignal.aborted) throw new DOMException('已取消助手下载', 'AbortError')
    const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (actual !== release.sha256.toLowerCase()) throw new Error('助手安装包完整性校验失败，未保存文件；请刷新发布信息后重试')
    return new Blob([bytes], { type: 'application/zip' })
  })
}