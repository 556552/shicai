import { savedAccessToken } from '../backend'
import { fetchBoundedDynamicImageBlob } from './dynamicImageFetch'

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
  if (shouldFetchDynamicImage(source)) {
    const headers: Record<string, string> = {}
    const token = savedAccessToken()
    if (token) headers['x-access-token'] = token
    const blob = await fetchBoundedDynamicImageBlob(source, {
      credentials: 'include',
      headers,
    }, fetch, { signal })
    const objectUrl = URL.createObjectURL(blob)
    try {
      return await decodeDynamicImage(objectUrl, false, objectUrl, signal)
    } catch (error) {
      URL.revokeObjectURL(objectUrl)
      throw error
    }
  }
  return decodeDynamicImage(source, shouldUseAnonymousImage(source), null, signal)
}

function decodeDynamicImage(source: string, anonymous: boolean, objectUrl: string | null, signal: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    const cleanup = () => signal.removeEventListener('abort', handleAbort)
    const handleAbort = () => {
      cleanup()
      image.onload = null
      image.onerror = null
      image.src = ''
      reject(abortError(signal))
    }
    if (anonymous) image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.onload = () => {
      cleanup()
      if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
      resolve(image)
    }
    image.onerror = () => {
      cleanup()
      reject(new Error('image decode failed'))
    }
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