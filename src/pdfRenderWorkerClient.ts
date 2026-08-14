import type {
  PdfRenderWorkerPage,
  PdfRenderWorkerRequest,
  PdfRenderWorkerResponse,
} from './pdfRenderProtocol'

type PendingRequest = {
  onProgress?: (pageNumber: number) => void
  reject: (error: Error) => void
  resolve: (value: unknown) => void
  sourceId: string
  timer: number
}

type RequestWithoutId<Request> = Request extends { requestId: number } ? Omit<Request, 'requestId'> : never
type WorkerCallRequest = RequestWithoutId<PdfRenderWorkerRequest>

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
  worker = new Worker(new URL('./pdfRenderWorker.ts', import.meta.url), { type: 'module' })
  worker.addEventListener('message', (event: MessageEvent<PdfRenderWorkerResponse>) => {
    const response = event.data
    const request = pending.get(response.requestId)
    if (!request) return
    if (response.type === 'progress') {
      request.onProgress?.(response.pageNumber)
      return
    }
    pending.delete(response.requestId)
    window.clearTimeout(request.timer)
    if (response.type === 'error') request.reject(new Error(response.error))
    else if (response.type === 'registered') request.resolve(response.pageCount)
    else request.resolve(response.pages)
    scheduleWorkerTermination()
  })
  worker.addEventListener('error', () => clearWorker(new Error('PDF 渲染 Worker 异常退出')))
  return worker
}

function callWorker<Result>(
  request: WorkerCallRequest,
  onProgress?: (pageNumber: number) => void,
) {
  if (idleTimer !== null) window.clearTimeout(idleTimer)
  requestId += 1
  const message = { ...request, requestId } as PdfRenderWorkerRequest
  return new Promise<Result>((resolve, reject) => {
    const currentRequestId = requestId
    const timer = window.setTimeout(() => {
      const current = pending.get(currentRequestId)
      if (!current) return
      pending.delete(currentRequestId)
      current.reject(new Error('PDF 渲染 Worker 请求超时'))
      scheduleWorkerTermination()
    }, PDF_WORKER_REQUEST_TIMEOUT_MS)
    pending.set(currentRequestId, {
      onProgress,
      reject,
      resolve: resolve as (value: unknown) => void,
      sourceId: request.sourceId,
      timer,
    })
    try {
      pdfWorker().postMessage(message)
    } catch (error) {
      window.clearTimeout(timer)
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
  }, onProgress)
}

export function releasePdfRenderSource(sourceId: string) {
  registeredSources.delete(sourceId)
  for (const [id, request] of pending) {
    if (request.sourceId !== sourceId) continue
    window.clearTimeout(request.timer)
    request.reject(new Error('PDF 渲染源已释放'))
    pending.delete(id)
  }
  worker?.postMessage({ sourceId, type: 'release' } satisfies PdfRenderWorkerRequest)
  scheduleWorkerTermination()
}
