import { ensurePdfRuntimeCompatibility } from './pdfRuntimeCompat'
import type { PdfRenderWorkerPage, PdfRenderWorkerRequest, PdfRenderWorkerResponse } from './pdfRenderProtocol'

type PdfDocument = Awaited<ReturnType<typeof loadPdfDocument>>

const documents = new Map<string, PdfDocument>()
const workerScope = globalThis as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<PdfRenderWorkerRequest>) => void) => void
  location: Location
  postMessage: (message: PdfRenderWorkerResponse) => void
}

ensurePdfRuntimeCompatibility()

workerScope.addEventListener('message', (event) => {
  void handleRequest(event.data)
})

async function handleRequest(request: PdfRenderWorkerRequest) {
  if (request.type === 'release') {
    const document = documents.get(request.sourceId)
    documents.delete(request.sourceId)
    await document?.destroy()
    return
  }
  try {
    if (request.type === 'register') {
      const previous = documents.get(request.sourceId)
      if (previous) await previous.destroy()
      const document = await loadPdfDocument(request.file, request.rangeChunkBytes)
      documents.set(request.sourceId, document)
      workerScope.postMessage({ pageCount: document.proxy.numPages, requestId: request.requestId, type: 'registered' })
      return
    }
    const document = documents.get(request.sourceId)
    if (!document) throw new Error('PDF 渲染源已释放')
    if (request.type === 'extractText') {
      workerScope.postMessage({
        requestId: request.requestId,
        text: await extractDocumentText(document.proxy),
        type: 'textExtracted',
      })
      return
    }
    const pages: PdfRenderWorkerPage[] = []
    for (const pageNumber of request.pageNumbers) {
      workerScope.postMessage({ pageNumber, requestId: request.requestId, type: 'progress' })
      const page = await document.proxy.getPage(pageNumber)
      const viewport = page.getViewport({ scale: request.scale })
      const width = Math.max(1, Math.ceil(viewport.width))
      const height = Math.max(1, Math.ceil(viewport.height))
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法创建 PDF 离屏画布')
      context.fillStyle = request.background
      context.fillRect(0, 0, width, height)
      await page.render({
        background: request.background,
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise
      pages.push({
        blob: await canvasBlob(canvas, request.mimeType, request.quality),
        height,
        pageNumber,
        width,
      })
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

async function extractDocumentText(document: PdfDocument['proxy']) {
  const pages: string[] = []
  let extractedTextPages = 0
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const textContent = await page.getTextContent()
    const text = textContent.items
      .map((item) => 'str' in item ? `${item.str}${item.hasEOL ? '\n' : ' '}` : '')
      .join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim()
    if (text) extractedTextPages += 1
    pages.push(text)
  }
  const content = pages.join('\n\f\n').trim()
  return {
    content,
    extractedTextPages,
    pageCount: document.numPages,
    textLength: content.replace(/\s/g, '').length,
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
  return {
    proxy: await loadingTask.promise,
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
