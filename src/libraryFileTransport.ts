import { BackendResponseError, isTauriRuntime, libraryFileRequestContext, openLibraryFileDownload } from './backend'
import type { LibraryFileUploadResult } from './libraryFileTypes'

function fileErrorFields(body: unknown) {
  const fields = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  return { message: typeof fields.error === 'string' ? fields.error : '文件请求失败', code: fields.code, details: fields.details }
}

async function resourceErrorFields(response: Response, signal?: AbortSignal) {
  const reader = response.body?.getReader()
  if (!reader) return fileErrorFields(null)
  const abort = () => { void reader.cancel().catch(() => undefined) }
  signal?.addEventListener('abort', abort, { once: true })
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      if (signal?.aborted) throw new DOMException('已取消资源读取', 'AbortError')
      const { done, value } = await reader.read()
      if (signal?.aborted) throw new DOMException('已取消资源读取', 'AbortError')
      if (done) break
      total += value.byteLength
      // 错误页同样可能无限输出；不为解析错误信息消耗安装包/文件下载的容量。
      if (total > 64 * 1024) return fileErrorFields(null)
      chunks.push(value)
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
    try { return fileErrorFields(JSON.parse(new TextDecoder().decode(bytes))) } catch { return fileErrorFields(null) }
  } finally { signal?.removeEventListener('abort', abort); void reader.cancel().catch(() => undefined); reader.releaseLock() }
}

/** 原件直接发送 Blob；不走文本导入、图片压缩或 Base64，上传取消也不留下可见半文件。 */
export async function uploadLibraryFile(file: File, options: {
  groupId: number
  relativePath?: string
  requestId?: string
  parentFileId?: number
  role?: 'resource' | 'snapshot'
  signal?: AbortSignal
  onProgress?: (progress: number) => void
}): Promise<LibraryFileUploadResult> {
  const context = await libraryFileRequestContext(options.signal)
  const { apiBase, assertActive, headers, formatError, rejectAccess } = context
  const id = options.requestId ?? context.requestId
  const query = new URLSearchParams({ groupId: String(options.groupId), name: file.name, requestId: id })
  if (options.relativePath) query.set('path', options.relativePath)
  if (options.parentFileId) query.set('parentFileId', String(options.parentFileId))
  if (options.role) query.set('role', options.role)
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    const abort = () => request.abort()
    const cleanup = () => options.signal?.removeEventListener('abort', abort)
    request.open('POST', `${apiBase}/api/library-files/upload?${query}`)
    request.withCredentials = true
    request.timeout = context.timeoutMs
    for (const [name, value] of Object.entries({ ...headers, 'content-type': file.type || 'application/octet-stream', 'x-request-id': id, 'x-response-mode': 'invalidation' })) request.setRequestHeader(name, value)
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(Math.round(event.loaded / event.total * 100))
    }
    request.onload = () => {
      cleanup()
      try {
        assertActive()
        const body: unknown = JSON.parse(request.responseText)
        if (request.status < 200 || request.status >= 300) {
          if (request.status === 401) rejectAccess()
          const fields = fileErrorFields(body)
          throw new BackendResponseError(formatError(fields.message, request.status, id), {
            status: request.status, code: fields.code, details: fields.details,
          })
        }
        const result = body as LibraryFileUploadResult
        if (!result.file || !Number.isSafeInteger(result.file.id)) throw new Error('服务器未返回有效的文件保存结果')
        // 成功写响应直接刷新目录；与先到的 SSE 共用版本去重，断线时也不会留下旧容量。
        context.publishInvalidation(body)
        options.onProgress?.(100)
        resolve(result)
      } catch (error) { reject(error instanceof Error ? error : new Error(String(error))) }
    }
    request.onerror = () => { cleanup(); reject(new Error('文件上传连接中断，请刷新文件列表确认保存结果后重试')) }
    request.ontimeout = () => { cleanup(); reject(new Error(`等待文件保存结果超时，请刷新确认后重试（请求 ID：${id}）`)) }
    request.onabort = () => { cleanup(); reject(new DOMException('已取消文件上传', 'AbortError')) }
    options.signal?.addEventListener('abort', abort, { once: true })
    if (options.signal?.aborted) { cleanup(); reject(new DOMException('已取消文件上传', 'AbortError')); return }
    request.send(file)
  })
}

/** 限定到当前服务的文件路由，避免把访问凭据发送到文件内容提供的外部地址。 */
export async function fetchLibraryFileResource(path: string, signal?: AbortSignal) {
  return fetchAuthenticatedResource(path, signal, '/api/library-files/')
}

/** 同服务资源共用现有身份租约和 Cookie；禁止重定向把凭据交给另一服务。 */
export async function fetchBackendResource(path: string, signal?: AbortSignal) {
  return fetchAuthenticatedResource(path, signal, '/api/')
}

// 预览和下载统一校验服务边界及部署前缀，避免原件下载绕回域名根路径。
function resourceUrl(path: string, apiBase: string, prefix: string) {
  const base = new URL(apiBase || window.location.origin, typeof window !== 'undefined' ? window.location.href : undefined)
  const basePath = base.pathname.replace(/\/$/, '')
  // /api 输入属于服务根；已含部署前缀的绝对地址不再重复补前缀。
  const url = new URL(path.startsWith(prefix) ? basePath + path : path, base)
  const resourcePrefix = basePath + prefix
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash
    || url.username || url.password || url.origin !== base.origin || !url.pathname.startsWith(resourcePrefix)) {
    throw new Error('资源地址不属于当前数据服务')
  }
  return url
}

async function fetchAuthenticatedResource(path: string, signal: AbortSignal | undefined, prefix: string) {
  const { apiBase, assertActive, headers, rejectAccess } = await libraryFileRequestContext(signal)
  const url = resourceUrl(path, apiBase, prefix)
  if (signal?.aborted) throw new DOMException('已取消资源读取', 'AbortError')
  assertActive()
  const response = await fetch(url, { headers, credentials: 'include', signal, redirect: 'error' })
  try { assertActive(); if (signal?.aborted) throw new DOMException('已取消资源读取', 'AbortError') }
  catch (error) { void response.body?.cancel().catch(() => undefined); throw error }
  if (!response.ok) {
    const fields = await resourceErrorFields(response, signal)
    assertActive()
    if (response.status === 401) rejectAccess()
    throw new BackendResponseError(fields.message, { status: response.status, code: fields.code, details: fields.details })
  }
  return response
}

export async function downloadLibraryFileResource(path: string, fileName: string) {
  const { apiBase, assertActive } = await libraryFileRequestContext()
  const url = resourceUrl(path, apiBase, '/api/library-files/')
  if (!url.searchParams.get('ticket')) {
    throw new Error('文件下载地址无效，请重新打开文件后重试')
  }
  assertActive()
  // 短期文件票据由服务器签发，直接下载让浏览器流式落盘，避免大文件占用双份 Blob 内存。
  url.searchParams.set('download', '1')
  // WKWebView 对跨源附件下载支持不一致，交给系统浏览器流式保存，不把原件拉进 JS。
  if (isTauriRuntime()) { await openLibraryFileDownload(url.href); return }
  const link = document.createElement('a')
  link.href = url.href
  link.download = fileName
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
}