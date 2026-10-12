import { protectMarkdownCode } from './clipboardTextNormalize'
import { withClipboardReadBudget } from './modules/clipboardReadRequest'

const REMOTE_IMAGE_PATTERN = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+|blob:[^)\s]+)\)/g
const MAX_CLIPBOARD_INLINE_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_CLIPBOARD_INLINE_IMAGES = 12
const MAX_CLIPBOARD_INLINE_TOTAL_BYTES = 8 * 1024 * 1024
const INLINE_FETCH_TIMEOUT_MS = 4000
const INLINE_TOTAL_TIMEOUT_MS = 8000

export type ClipboardImageFetch = (input: string, init?: RequestInit) => Promise<Response>

/** 粘贴时尽量把会过期的图床/临时地址落成 data URL，刷新后预览才还能看见图。 */
export async function inlineClipboardMarkdownImages(
  markdown: string,
  fetchImpl: ClipboardImageFetch = fetch,
  options: { signal?: AbortSignal } = {},
) {
  options.signal?.throwIfAborted()
  const protectedCode = protectMarkdownCode(String(markdown ?? ''))
  const source = protectedCode.text
  let text = source
  let inlined = 0
  let totalBytes = 0
  let attempts = 0
  const deadline = Date.now() + INLINE_TOTAL_TIMEOUT_MS
  const fetched = new Map<string, Awaited<ReturnType<typeof fetchClipboardImageAsDataUrl>>>()
  for (const match of source.matchAll(REMOTE_IMAGE_PATTERN)) {
    options.signal?.throwIfAborted()
    if (inlined >= MAX_CLIPBOARD_INLINE_IMAGES || totalBytes >= MAX_CLIPBOARD_INLINE_TOTAL_BYTES) break
    const url = match[2] ?? ''
    let persisted = fetched.get(url) ?? null
    if (!fetched.has(url)) {
      if (attempts >= MAX_CLIPBOARD_INLINE_IMAGES || totalBytes >= MAX_CLIPBOARD_INLINE_TOTAL_BYTES) break
      const remainingMs = deadline - Date.now()
      if (remainingMs <= 0) break
      attempts += 1
      persisted = await fetchClipboardImageAsDataUrl(
        url,
        fetchImpl,
        Math.min(INLINE_FETCH_TIMEOUT_MS, remainingMs),
        Math.min(MAX_CLIPBOARD_INLINE_IMAGE_BYTES, MAX_CLIPBOARD_INLINE_TOTAL_BYTES - totalBytes),
        options.signal,
      )
      options.signal?.throwIfAborted()
      fetched.set(url, persisted)
    }
    if (!persisted) continue
    if (totalBytes + persisted.bytes > MAX_CLIPBOARD_INLINE_TOTAL_BYTES) continue
    text = text.replace(match[0], `![${match[1] ?? ''}](${persisted.dataUrl})`)
    totalBytes += persisted.bytes
    inlined += 1
  }
  return { text: protectedCode.restore(text), inlined }
}

async function fetchClipboardImageAsDataUrl(
  url: string,
  fetchImpl: ClipboardImageFetch,
  timeoutMs: number,
  maxBytes: number,
  signal?: AbortSignal,
) {
  if (!url || url.startsWith('data:')) return null
  try {
    // 响应头、流读取与 FileReader 共用一次预算；关闭采集时也停止底层下载和转换。
    return await withClipboardReadBudget(async (requestSignal) => {
      const response = await fetchImpl(url, { signal: requestSignal, mode: 'cors', credentials: 'omit' })
      if (requestSignal.aborted || !response.ok) {
        void response.body?.cancel().catch(() => undefined)
        requestSignal.throwIfAborted()
        return null
      }
      const blob = await readBoundedImageBlob(response, maxBytes, requestSignal)
      if (!blob) return null
      const dataUrl = await blobToDataUrl(blob, requestSignal)
      return dataUrl ? { dataUrl, bytes: blob.size } : null
    }, { signal, readTimeoutMs: timeoutMs })
  } catch {
    signal?.throwIfAborted()
    return null
  }
}

async function readBoundedImageBlob(response: Response, maxBytes: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  if (!contentType.startsWith('image/') || maxBytes <= 0) {
    void response.body?.cancel().catch(() => undefined)
    return null
  }
  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    void response.body?.cancel().catch(() => undefined)
    return null
  }
  if (!response.body) {
    const blob = await response.blob()
    signal.throwIfAborted()
    return blob.size > 0 && blob.size <= maxBytes && blob.type.startsWith('image/') ? blob : null
  }

  const reader = response.body.getReader()
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  const chunks: ArrayBuffer[] = []
  let bytes = 0
  try {
    while (true) {
      const result = await reader.read()
      signal.throwIfAborted()
      if (result.done) break
      if (bytes + result.value.byteLength > maxBytes) {
        cancel()
        return null
      }
      const chunk = new Uint8Array(result.value.byteLength)
      chunk.set(result.value)
      chunks.push(chunk.buffer)
      bytes += result.value.byteLength
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
  return bytes ? new Blob(chunks, { type: contentType }) : null
}

function blobToDataUrl(blob: Blob, signal: AbortSignal) {
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader()
    const done = (value: string | null) => {
      signal.removeEventListener('abort', cancel)
      reader.onload = null; reader.onerror = null; reader.onabort = null
      resolve(value)
    }
    const cancel = () => { try { reader.abort() } catch { /* 已结束或受限实现仍应释放等待。 */ } done(null) }
    reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => done(null)
    reader.onabort = () => done(null)
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    else { try { reader.readAsDataURL(blob) } catch { done(null) } }
  })
}