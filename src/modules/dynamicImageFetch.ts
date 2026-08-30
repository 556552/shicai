const DEFAULT_DYNAMIC_IMAGE_MAX_BYTES = 16 * 1024 * 1024
const DEFAULT_DYNAMIC_IMAGE_TIMEOUT_MS = 15_000

export const DYNAMIC_IMAGE_MAX_BYTES = configuredLimit(
  import.meta.env.VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES,
  DEFAULT_DYNAMIC_IMAGE_MAX_BYTES,
  64 * 1024,
  64 * 1024 * 1024,
)
export const DYNAMIC_IMAGE_TIMEOUT_MS = configuredLimit(
  import.meta.env.VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS,
  DEFAULT_DYNAMIC_IMAGE_TIMEOUT_MS,
  1_000,
  60_000,
)

export type DynamicImageFetchOptions = {
  maxBytes?: number
  signal?: AbortSignal
  timeoutMs?: number
}

/** 远程背景只在完整请求期限与字节预算内落成 Blob，避免 response.blob() 无界缓冲。 */
export async function fetchBoundedDynamicImageBlob(
  source: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch,
  options: DynamicImageFetchOptions = {},
) {
  const maxBytes = boundedOption(options.maxBytes, DYNAMIC_IMAGE_MAX_BYTES)
  const timeoutMs = boundedOption(options.timeoutMs, DYNAMIC_IMAGE_TIMEOUT_MS)
  const externalSignal = options.signal ?? init.signal ?? undefined
  const controller = new AbortController()
  const abortFromExternal = () => controller.abort(externalSignal?.reason)
  if (externalSignal?.aborted) abortFromExternal()
  else externalSignal?.addEventListener('abort', abortFromExternal, { once: true })
  const timeout = globalThis.setTimeout(() => {
    controller.abort(new DOMException('背景图下载超时', 'TimeoutError'))
  }, timeoutMs)

  try {
    const response = await fetchImpl(source, { ...init, signal: controller.signal })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error(`背景图下载失败 (${response.status})`)
    }
    return await readBoundedDynamicImageResponse(response, maxBytes, controller.signal)
  } catch (error) {
    if (controller.signal.aborted) {
      throw abortReason(controller.signal, '背景图下载已取消')
    }
    throw error
  } finally {
    globalThis.clearTimeout(timeout)
    externalSignal?.removeEventListener('abort', abortFromExternal)
  }
}

export async function readBoundedDynamicImageResponse(
  response: Response,
  maxBytes = DYNAMIC_IMAGE_MAX_BYTES,
  signal?: AbortSignal,
) {
  const safeMaxBytes = boundedOption(maxBytes, DYNAMIC_IMAGE_MAX_BYTES)
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  if (!contentType.startsWith('image/')) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('背景图响应格式不正确')
  }
  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > safeMaxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(`背景图不能超过 ${safeMaxBytes} 字节`)
  }
  if (!response.body) throw new Error('背景图响应缺少可读取内容')

  const reader = response.body.getReader()
  const chunks: ArrayBuffer[] = []
  let receivedBytes = 0
  try {
    while (true) {
      const result = await readStreamChunk(reader, signal)
      if (result.done) break
      receivedBytes += result.value.byteLength
      if (receivedBytes > safeMaxBytes) {
        throw new Error(`背景图不能超过 ${safeMaxBytes} 字节`)
      }
      const copy = new Uint8Array(result.value.byteLength)
      copy.set(result.value)
      chunks.push(copy.buffer)
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }
  return new Blob(chunks, { type: contentType })
}

function readStreamChunk(reader: ReadableStreamDefaultReader<Uint8Array>, signal?: AbortSignal) {
  if (!signal) return reader.read()
  if (signal.aborted) return Promise.reject(abortReason(signal, '背景图下载已取消'))
  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    const handleAbort = () => {
      cleanup()
      reject(abortReason(signal, '背景图下载已取消'))
    }
    const cleanup = () => signal.removeEventListener('abort', handleAbort)
    signal.addEventListener('abort', handleAbort, { once: true })
    void reader.read().then(
      (result) => { cleanup(); resolve(result) },
      (error: unknown) => { cleanup(); reject(errorReason(error, '背景图读取失败')) },
    )
  })
}

function abortReason(signal: AbortSignal, fallback: string) {
  return signal.reason instanceof Error ? signal.reason : new DOMException(fallback, 'AbortError')
}

function errorReason(error: unknown, fallback: string) {
  return error instanceof Error ? error : new Error(fallback)
}

function boundedOption(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && Number(value) > 0 ? Math.max(1, Math.trunc(Number(value))) : fallback
}

function configuredLimit(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0
    ? Math.max(min, Math.min(max, Math.trunc(parsed)))
    : fallback
}
