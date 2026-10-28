import { ensurePdfRuntimeCompatibility } from './pdfRuntimeCompat'
import { constrainedPdfRenderSize, type PdfRenderWorkerPage, type PdfRenderWorkerRequest, type PdfRenderWorkerResponse } from './pdfRenderProtocol'

type PdfDocument = Awaited<ReturnType<typeof loadPdfDocument>>

const documents = new Map<string, PdfDocument>()
const sourceTasks = new Map<string, Promise<void>>()
const releasedSources = new Set<string>()
const activeRenderTasks = new Map<string, { requestId: number; task: { cancel: () => void } }>()
const pendingRenderRequests = new Set<number>()
const cancelledRequests = new Set<number>()
const workerScope = globalThis as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<PdfRenderWorkerRequest>) => void) => void
  location: Location
  postMessage: (message: PdfRenderWorkerResponse) => void
}

ensurePdfRuntimeCompatibility()

workerScope.addEventListener('message', (event) => {
  const request = event.data
  if (request.type === 'cancel') {
    if (pendingRenderRequests.has(request.requestId)) cancelledRequests.add(request.requestId)
    const active = activeRenderTasks.get(request.sourceId)
    if (active?.requestId === request.requestId) active.task.cancel()
    return
  }
  if (request.type === 'render') pendingRenderRequests.add(request.requestId)
  if (request.type === 'release') {
    releasedSources.add(request.sourceId)
    activeRenderTasks.get(request.sourceId)?.task.cancel()
  }
  const previous = sourceTasks.get(request.sourceId) ?? Promise.resolve()
  // 同一 PDF 来源严格串行，避免 render/release/register 互相穿插。
  const task = previous.catch(() => undefined).then(() => handleRequest(request))
  sourceTasks.set(request.sourceId, task)
  void task.finally(() => {
    if (sourceTasks.get(request.sourceId) === task) sourceTasks.delete(request.sourceId)
    if (request.type === 'render') {
      pendingRenderRequests.delete(request.requestId)
      cancelledRequests.delete(request.requestId)
    }
  })
})

async function handleRequest(request: Exclude<PdfRenderWorkerRequest, { type: 'cancel' }>) {
  if (request.type === 'release') {
    const document = documents.get(request.sourceId)
    documents.delete(request.sourceId)
    await document?.destroy()
    releasedSources.delete(request.sourceId)
    return
  }
  try {
    if (request.type === 'register') {
      const previous = documents.get(request.sourceId)
      if (previous) await previous.destroy()
      const document = await loadPdfDocument(request.file, request.rangeChunkBytes)
      if (releasedSources.has(request.sourceId)) {
        await document.destroy()
        return
      }
      documents.set(request.sourceId, document)
      workerScope.postMessage({ pageCount: document.proxy.numPages, requestId: request.requestId, type: 'registered' })
      return
    }
    const ensureCurrentRender = () => {
      if (releasedSources.has(request.sourceId) || cancelledRequests.has(request.requestId)) throw new Error('PDF 渲染已取消')
    }
    ensureCurrentRender()
    const document = documents.get(request.sourceId)
    if (!document) throw new Error('PDF 渲染源已释放')
    const pages: PdfRenderWorkerPage[] = []
    for (const pageNumber of request.pageNumbers) {
      ensureCurrentRender()
      workerScope.postMessage({ pageNumber, requestId: request.requestId, type: 'progress' })
      const page = await document.proxy.getPage(pageNumber)
      let canvas: OffscreenCanvas | null = null
      try {
        ensureCurrentRender()
        const requestedViewport = page.getViewport({ scale: request.scale })
        const constrained = constrainedPdfRenderSize(requestedViewport.width, requestedViewport.height)
        // Recreate the viewport at the constrained scale so PDF.js also renders
        // into the bounded canvas instead of merely clipping an oversized one.
        const viewport = constrained.scaleFactor < 1
          ? page.getViewport({ scale: request.scale * constrained.scaleFactor })
          : requestedViewport
        const width = constrained.width
        const height = constrained.height
        canvas = new OffscreenCanvas(width, height)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('无法创建 PDF 离屏画布')
        context.fillStyle = request.background
        context.fillRect(0, 0, width, height)
        const renderTask = page.render({
          background: request.background,
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: context as unknown as CanvasRenderingContext2D,
          viewport,
        })
        activeRenderTasks.set(request.sourceId, { requestId: request.requestId, task: renderTask })
        try {
          await renderTask.promise
        } finally {
          if (activeRenderTasks.get(request.sourceId)?.task === renderTask) activeRenderTasks.delete(request.sourceId)
        }
        ensureCurrentRender()
        const blob = await canvasBlob(canvas, request.mimeType, request.quality)
        ensureCurrentRender()
        pages.push({
          blob,
          height,
          pageNumber,
          scale: request.scale * constrained.scaleFactor,
          width,
        })
      } finally {
        if (canvas) {
          canvas.width = 0
          canvas.height = 0
        }
        page.cleanup()
      }
    }
    workerScope.postMessage({ pages, requestId: request.requestId, type: 'rendered' })
  } catch (error) {
    workerScope.postMessage({
      error: error instanceof Error ? error.message : 'PDF 渲染失败',
      requestId: request.requestId,
      type: 'error',
    })
  }
}

async function canvasBlob(canvas: OffscreenCanvas, mimeType: 'image/png' | 'image/webp', quality: number) {
  try {
    return await canvas.convertToBlob({ type: mimeType, quality })
  } catch {
    return canvas.convertToBlob({ type: 'image/png' })
  }
}

async function loadPdfDocument(file: File, rangeChunkBytes: number) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString()
  const range = await createFileRangeTransport(pdfjs.PDFDataRangeTransport, file, rangeChunkBytes)
  const loadingTask = pdfjs.getDocument({
    cMapUrl: pdfJsAssetUrl('cmaps/'),
    iccUrl: pdfJsAssetUrl('iccs/'),
    range,
    rangeChunkSize: normalizedRangeChunkBytes(rangeChunkBytes),
    disableAutoFetch: true,
    disableStream: true,
    isImageDecoderSupported: false,
    isOffscreenCanvasSupported: true,
    standardFontDataUrl: pdfJsAssetUrl('standard_fonts/'),
    useSystemFonts: true,
    wasmUrl: pdfJsAssetUrl('wasm/'),
  })
  const proxy = await loadingTask.promise.catch(async (error: unknown) => {
    // 注册失败不会进入 documents，必须在此回收任务，保留原解析错误供调用方提示。
    range.abort()
    await loadingTask.destroy().catch(() => undefined)
    throw error
  })
  return {
    proxy,
    destroy: () => loadingTask.destroy(),
  }
}

type PdfRangeTransportConstructor = typeof import('pdfjs-dist').PDFDataRangeTransport

async function createFileRangeTransport(Transport: PdfRangeTransportConstructor, file: File, rangeChunkBytes: number) {
  const chunkBytes = normalizedRangeChunkBytes(rangeChunkBytes)
  const initialData = new Uint8Array(await file.slice(0, Math.min(file.size, chunkBytes)).arrayBuffer())
  return new class extends Transport {
    private aborted = false

    constructor() {
      super(file.size, initialData, true, file.name)
    }

    requestDataRange(begin: number, end: number) {
      void file.slice(begin, end).arrayBuffer().then((content) => {
        if (!this.aborted) this.onDataRange(begin, new Uint8Array(content))
      }).catch(() => {
        if (!this.aborted) this.onDataRange(begin, new Uint8Array())
      })
    }

    abort() {
      this.aborted = true
    }
  }()
}

function normalizedRangeChunkBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 16 * 1024 * 1024
  return Math.min(16 * 1024 * 1024, Math.max(64 * 1024, Math.floor(value)))
}

function pdfJsAssetUrl(path: string) {
  const basePath = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : `${import.meta.env.BASE_URL}pdfjs/`
  return new URL(`${basePath}${path}`, workerScope.location.href).toString()
}
