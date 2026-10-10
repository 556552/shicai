import { protectMarkdownCode } from './clipboardTextNormalize'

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
) {
  const protectedCode = protectMarkdownCode(String(markdown ?? ''))
  const source = protectedCode.text
  let text = source
  let inlined = 0
  let totalBytes = 0
  let attempts = 0
  const deadline = Date.now() + INLINE_TOTAL_TIMEOUT_MS
  const fetched = new Map<string, Awaited<ReturnType<typeof fetchClipboardImageAsDataUrl>>>()
  for (const match of source.matchAll(REMOTE_IMAGE_PATTERN)) {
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
      )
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
) {
  if (!url || url.startsWith('data:')) return null
  const controller = typeof AbortController === 'undefined' ? null : new AbortController()
  let timer = 0
  try {
    const response = await Promise.race([
      fetchImpl(url, {
        signal: controller?.signal,
        mode: 'cors',
        credentials: 'omit',
      }),
      new Promise<null>((resolve) => {
        timer = globalThis.setTimeout(() => {
          controller?.abort()
          resolve(null)
        }, Math.max(1, timeoutMs))
      }),
    ])
    if (!response) return null
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return null
    }
    const blob = await readBoundedImageBlob(response, maxBytes)
    if (!blob) return null
    const dataUrl = await blobToDataUrl(blob)
    return dataUrl ? { dataUrl, bytes: blob.size } : null
  } catch {
    return null
  } finally {
    if (timer) globalThis.clearTimeout(timer)
  }
}

async function readBoundedImageBlob(response: Response, maxBytes: number) {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  if (!contentType.startsWith('image/') || maxBytes <= 0) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  if (!response.body) {
    const blob = await response.blob()
    return blob.size <= maxBytes && blob.type.startsWith('image/') ? blob : null
  }

  const reader = response.body.getReader()
  const chunks: ArrayBuffer[] = []
  let bytes = 0
  try {
    while (true) {
      const result = await reader.read()
      if (result.done) break
      if (bytes + result.value.byteLength > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      const chunk = new Uint8Array(result.value.byteLength)
      chunk.set(result.value)
      chunks.push(chunk.buffer)
      bytes += result.value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  return new Blob(chunks, { type: contentType })
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}
