const REMOTE_IMAGE_PATTERN = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+|blob:[^)\s]+)\)/g
const MAX_CLIPBOARD_INLINE_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_CLIPBOARD_INLINE_IMAGES = 12
const MAX_CLIPBOARD_INLINE_TOTAL_BYTES = 8 * 1024 * 1024
const INLINE_FETCH_TIMEOUT_MS = 4000

export type ClipboardImageFetch = (input: string, init?: RequestInit) => Promise<Response>

/** 粘贴时尽量把会过期的图床/临时地址落成 data URL，刷新后预览才还能看见图。 */
export async function inlineClipboardMarkdownImages(
  markdown: string,
  fetchImpl: ClipboardImageFetch = fetch,
) {
  const source = String(markdown ?? '')
  const matches = [...source.matchAll(REMOTE_IMAGE_PATTERN)]
  if (!matches.length) return { text: source, inlined: 0 }
  let text = source
  let inlined = 0
  let totalBytes = 0
  for (const match of matches) {
    if (inlined >= MAX_CLIPBOARD_INLINE_IMAGES || totalBytes >= MAX_CLIPBOARD_INLINE_TOTAL_BYTES) break
    const url = match[2] ?? ''
    const persisted = await fetchClipboardImageAsDataUrl(url, fetchImpl)
    if (!persisted) continue
    if (totalBytes + persisted.bytes > MAX_CLIPBOARD_INLINE_TOTAL_BYTES) continue
    text = text.replace(match[0], `![${match[1] ?? ''}](${persisted.dataUrl})`)
    totalBytes += persisted.bytes
    inlined += 1
  }
  return { text, inlined }
}

async function fetchClipboardImageAsDataUrl(url: string, fetchImpl: ClipboardImageFetch) {
  if (!url || url.startsWith('data:')) return null
  const controller = typeof AbortController === 'undefined' ? null : new AbortController()
  const timer = controller ? globalThis.setTimeout(() => controller.abort(), INLINE_FETCH_TIMEOUT_MS) : 0
  try {
    const response = await fetchImpl(url, {
      signal: controller?.signal,
      mode: 'cors',
      credentials: 'omit',
    })
    if (!response.ok) return null
    const blob = await response.blob()
    if (!blob.type.startsWith('image/') || blob.size > MAX_CLIPBOARD_INLINE_IMAGE_BYTES) return null
    const dataUrl = await blobToDataUrl(blob)
    return dataUrl ? { dataUrl, bytes: blob.size } : null
  } catch {
    return null
  } finally {
    if (timer) globalThis.clearTimeout(timer)
  }
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}
