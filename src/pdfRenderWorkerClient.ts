import type {
  PdfRenderWorkerPage,
  PdfRenderWorkerRequest,
  PdfRenderWorkerResponse,
} from './pdfRenderProtocol'

type PendingRequest = {
  onProgress?: (pageNumber: number) => void
  removeAbortListener?: () => void
  reject: (error: Error) => void
  resolve: (value: unknown) => void
  sourceId: string
  timer: number
}

type RequestWithoutId<Request> = Request extends { requestId: number } ? Omit<Request, 'requestId'> : never
type WorkerCallRequest = RequestWithoutId<Exclude<PdfRenderWorkerRequest, { type: 'cancel' }>>

let worker: Worker | null = null
let requestId = 0
let idleTimer: number | null = null
const pending = new Map<number, PendingRequest>()
const registeredSources = new Set<string>()
const PDF_WORKER_REQUEST_TIMEOUT_MS = 120_000

export function pdfRenderWorkerSupported() {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
}

function clearWorker(error: Error) {
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = null
  worker?.terminate()
  worker = null
  registeredSources.clear()
  for (const request of pending.values()) {
    window.clearTimeout(request.timer)
    request.removeAbortListener?.()
    request.reject(error)
  }
  pending.clear()
}

function scheduleWorkerTermination() {
  if (registeredSources.size || pending.size || !worker) return
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  idleTimer = window.setTimeout(() => {
    idleTimer = null
    if (!registeredSources.size && !pending.size) clearWorker(new Error('PDF 渲染 Worker 已释放'))
  }, 30_000)
}

function pdfWorker() {
  if (worker) return worker
  const currentWorker = new Worker(new URL('./pdfRenderWorker.ts', import.meta.url), { type: 'module' })
  worker = currentWorker
  currentWorker.addEventListener('message', (event: MessageEvent<PdfRenderWorkerResponse>) => {
    if (worker !== currentWorker) return
    const response = event.data
    const request = pending.get(response.requestId)
    if (!request) return
    if (response.type === 'progress') {
      request.onProgress?.(response.pageNumber)
      return
    }
    pending.delete(response.requestId)
    window.clearTimeout(request.timer)
    request.removeAbortListener?.()
    if (response.type === 'error') request.reject(new Error(response.error))
    else if (response.type === 'registered') request.resolve(response.pageCount)
    else request.resolve(response.pages)
    scheduleWorkerTermination()
  })
  // 终止不能撤回已排队的事件，旧实例不得清理恢复后创建的新 Worker。
  currentWorker.addEventListener('error', () => {
    if (worker === currentWorker) clearWorker(new Error('PDF 渲染 Worker 异常退出'))
  })
  currentWorker.addEventListener('messageerror', () => {
    if (worker === currentWorker) clearWorker(new Error('PDF 渲染 Worker 响应无法读取'))
  })
  return currentWorker
}

function callWorker<Result>(
  request: WorkerCallRequest,
  onProgress?: (pageNumber: number) => void,
  signal?: AbortSignal,
) {
  if (signal?.aborted) return Promise.reject(new DOMException('PDF 渲染已取消', 'AbortError'))
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  requestId += 1
  const message = { ...request, requestId } as PdfRenderWorkerRequest
  return new Promise<Result>((resolve, reject) => {
    const currentRequestId = requestId
    const timer = window.setTimeout(() => {
      if (!pending.has(currentRequestId)) return
      // 超时后 Worker 可能仍阻塞在 PDF 解析；注册源会阻止空闲回收，必须主动终止。
      clearWorker(new Error('PDF 渲染 Worker 请求超时'))
    }, PDF_WORKER_REQUEST_TIMEOUT_MS)
    pending.set(currentRequestId, {
      onProgress,
      reject,
      resolve: resolve as (value: unknown) => void,
      sourceId: request.sourceId,
      timer,
    })
    try {
      const currentWorker = pdfWorker()
      const abort = () => {
        const request = pending.get(currentRequestId)
        if (!request) return
        pending.delete(currentRequestId)
        window.clearTimeout(request.timer)
        request.removeAbortListener?.()
        // 只取消这一份显示预览，保存任务和同来源的其它请求继续执行。
        try {
          currentWorker.postMessage({ requestId: currentRequestId, sourceId: message.sourceId, type: 'cancel' } satisfies PdfRenderWorkerRequest)
        } catch {
          // Worker 已停止时无需再发取消包，但调用者仍必须立即收到取消结果。
        }
        request.reject(new DOMException('PDF 渲染已取消', 'AbortError'))
        scheduleWorkerTermination()
      }
      if (signal) {
        signal.addEventListener('abort', abort, { once: true })
        pending.get(currentRequestId)!.removeAbortListener = () => signal.removeEventListener('abort', abort)
      }
      currentWorker.postMessage(message)
    } catch (error) {
      window.clearTimeout(timer)
      pending.get(currentRequestId)?.removeAbortListener?.()
      pending.delete(currentRequestId)
      reject(error instanceof Error ? error : new Error('PDF 渲染 Worker 请求失败'))
    }
  })
}

export async function preparePdfRenderSource(sourceId: string, file: File, rangeChunkBytes: number) {
  if (!pdfRenderWorkerSupported()) return null
  if (registeredSources.has(sourceId)) throw new Error('PDF 渲染源已存在')
  try {
    const pageCount = await callWorker<number>({ file, rangeChunkBytes, sourceId, type: 'register' })
    registeredSources.add(sourceId)
    if (idleTimer !== null) window.clearTimeout(idleTimer)
    idleTimer = null
    return pageCount
  } catch (error) {
    worker?.postMessage({ sourceId, type: 'release' } satisfies PdfRenderWorkerRequest)
    scheduleWorkerTermination()
    throw error
  }
}

export function renderPdfPagesWithWorker(
  options: {
    background: string
    mimeType?: 'image/png' | 'image/webp'
    pageNumbers: number[]
    quality?: number
    scale: number
    sourceId: string
  },
  onProgress?: (pageNumber: number) => void,
  signal?: AbortSignal,
) {
  if (!registeredSources.has(options.sourceId)) {
    return Promise.reject(new Error('PDF 渲染源尚未准备'))
  }
  return callWorker<PdfRenderWorkerPage[]>({
    background: options.background,
    mimeType: options.mimeType ?? 'image/webp',
    pageNumbers: options.pageNumbers,
    quality: options.quality ?? 0.9,
    scale: options.scale,
    sourceId: options.sourceId,
    type: 'render',
  }, onProgress, signal)
}

export function releasePdfRenderSource(sourceId: string) {
  registeredSources.delete(sourceId)
  for (const [id, request] of pending) {
    if (request.sourceId !== sourceId) continue
    window.clearTimeout(request.timer)
    request.removeAbortListener?.()
    request.reject(new Error('PDF 渲染源已释放'))
    pending.delete(id)
  }
  worker?.postMessage({ sourceId, type: 'release' } satisfies PdfRenderWorkerRequest)
  scheduleWorkerTermination()
}
