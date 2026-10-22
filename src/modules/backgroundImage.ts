import { savedAccessToken } from '../backend'
import { DYNAMIC_IMAGE_TIMEOUT_MS, fetchBoundedDynamicImageBlob } from './dynamicImageFetch'

type DynamicImageLoadEntry = {
  consumers: number
  controller: AbortController
  promise: Promise<HTMLImageElement>
  settled: boolean
}
const dynamicImageLoadPromises = new Map<string, DynamicImageLoadEntry>()

export function loadDynamicImage(sources: string[], signal?: AbortSignal) {
  const candidates = [...new Set(sources.filter(Boolean))]
  if (!candidates.length) return Promise.reject(new Error('missing source'))
  if (signal?.aborted) return Promise.reject(abortError(signal))
  const key = candidates.join('\n')
  let entry = dynamicImageLoadPromises.get(key)
  if (!entry) {
    const controller = new AbortController()
    const request = loadDynamicImageCandidates(candidates, controller.signal)
    entry = { consumers: 0, controller, promise: request, settled: false }
    dynamicImageLoadPromises.set(key, entry)
    const current = entry
    const settle = () => {
      current.settled = true
      if (dynamicImageLoadPromises.get(key) === current) dynamicImageLoadPromises.delete(key)
    }
    void request.then(settle, settle)
  }
  entry.consumers += 1
  return waitForDynamicImageEntry(key, entry, signal)
}

function waitForDynamicImageEntry(key: string, entry: DynamicImageLoadEntry, signal?: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    let finished = false
    const release = () => {
      entry.consumers = Math.max(0, entry.consumers - 1)
      if (!entry.consumers && !entry.settled) {
        if (dynamicImageLoadPromises.get(key) === entry) dynamicImageLoadPromises.delete(key)
        entry.controller.abort()
      }
    }
    const finish = (callback: () => void) => {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', handleAbort)
      release()
      callback()
    }
    const handleAbort = () => finish(() => reject(abortError(signal)))
    if (signal?.aborted) handleAbort()
    else signal?.addEventListener('abort', handleAbort, { once: true })
    void entry.promise.then(
      (image) => finish(() => resolve(image)),
      (error: unknown) => finish(() => reject(error instanceof Error ? error : new Error('image load failed'))),
    )
  })
}

async function loadDynamicImageCandidates(sources: readonly string[], signal: AbortSignal) {
  for (const source of sources) {
    if (signal.aborted) throw abortError(signal)
    try {
      return await loadDynamicImageSource(source, signal)
    } catch {
      if (signal.aborted) throw abortError(signal)
      // Continue with the thumbnail or next candidate.
    }
  }
  throw new Error('image load failed')
}

async function loadDynamicImageSource(source: string, signal: AbortSignal) {
  const controller = new AbortController()
  const handleAbort = () => controller.abort(signal.reason)
  if (signal.aborted) handleAbort()
  else signal.addEventListener('abort', handleAbort, { once: true })
  // 每个候选共用下载与解码期限；同源 Image 悬挂也能继续尝试原图。
  const timeout = globalThis.setTimeout(() => {
    controller.abort(new DOMException('背景图读取超时', 'TimeoutError'))
  }, DYNAMIC_IMAGE_TIMEOUT_MS)
  let objectUrl: string | null = null
  try {
    if (shouldFetchDynamicImage(source)) {
      const headers: Record<string, string> = {}
      const token = savedAccessToken()
      if (token) headers['x-access-token'] = token
      const blob = await fetchBoundedDynamicImageBlob(source, {
        credentials: 'include',
        headers,
      }, fetch, { signal: controller.signal })
      objectUrl = URL.createObjectURL(blob)
    }
    return await decodeDynamicImage(objectUrl ?? source, !objectUrl && shouldUseAnonymousImage(source), controller.signal)
  } finally {
    globalThis.clearTimeout(timeout)
    signal.removeEventListener('abort', handleAbort)
    // onload 后 Image 已持有解码数据，成功、失败和取消都不再保留 Blob URL。
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }
}

function decodeDynamicImage(source: string, anonymous: boolean, signal: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    let finished = false
    const finish = (error?: Error) => {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', handleAbort)
      image.onload = null
      image.onerror = null
      if (error) { image.src = ''; reject(error) }
      else resolve(image)
    }
    const handleAbort = () => finish(abortError(signal))
    if (anonymous) image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.onload = () => finish()
    image.onerror = () => finish(new Error('image decode failed'))
    if (signal.aborted) handleAbort()
    else {
      signal.addEventListener('abort', handleAbort, { once: true })
      image.src = source
    }
  })
}

function abortError(signal?: AbortSignal) {
  return signal?.reason instanceof Error ? signal.reason : new DOMException('背景图读取已取消', 'AbortError')
}

function shouldFetchDynamicImage(source: string) {
  if (typeof window === 'undefined' || !/^https?:/i.test(source)) return false
  try {
    return new URL(source, window.location.href).origin !== window.location.origin
  } catch {
    return false
  }
}

function shouldUseAnonymousImage(source: string) {
  if (typeof window === 'undefined' || !/^https?:/i.test(source)) return false
  try {
    return new URL(source, window.location.href).origin !== window.location.origin
  } catch {
    return false
  }
}