import { ensurePdfRuntimeCompatibility } from './pdfRuntimeCompat'

const PDF_WORKER_CACHE_VERSION = 'pdf-assets-20260706'

export type PdfViewportLike = {
  width: number
  height: number
}

export type PdfPageLike = {
  cleanup?: () => void
  getViewport: (params: { scale: number }) => PdfViewportLike
  render: (params: {
    background?: string
    canvas: HTMLCanvasElement
    canvasContext: CanvasRenderingContext2D
    viewport: PdfViewportLike
  }) => { promise: Promise<void>; cancel?: () => void }
}

export type PdfDocumentLike = {
  numPages: number
  getPage: (pageNumber: number) => Promise<PdfPageLike>
  destroy?: () => Promise<void>
}

export async function loadPdfDocument(source: File | ArrayBuffer, rangeChunkBytes = 1024 * 1024) {
  ensurePdfRuntimeCompatibility()
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url)
  workerUrl.searchParams.set('v', PDF_WORKER_CACHE_VERSION)
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.toString()
  const normalizedRangeChunkBytes = normalizeRangeChunkBytes(rangeChunkBytes)
  const documentSource = source instanceof File
    ? {
        range: await createFileRangeTransport(pdfjs.PDFDataRangeTransport, source, normalizedRangeChunkBytes),
        rangeChunkSize: normalizedRangeChunkBytes,
        disableAutoFetch: true,
        disableStream: true,
      }
    : { data: new Uint8Array(source) }
  const loadingTask = pdfjs.getDocument({
    cMapUrl: pdfJsAssetUrl('cmaps/'),
    iccUrl: pdfJsAssetUrl('iccs/'),
    ...documentSource,
    isImageDecoderSupported: false,
    isOffscreenCanvasSupported: typeof OffscreenCanvas !== 'undefined',
    standardFontDataUrl: pdfJsAssetUrl('standard_fonts/'),
    useSystemFonts: true,
    wasmUrl: pdfJsAssetUrl('wasm/'),
  })
  const document = await loadingTask.promise.catch(async (error: unknown) => {
    // 解析失败时没有 document 可交给调用方回收；停止迟到的分段回调并释放 PDF.js Worker。
    documentSource.range?.abort()
    await loadingTask.destroy().catch(() => undefined)
    throw error
  })
  return {
    numPages: document.numPages,
    getPage: (pageNumber) => document.getPage(pageNumber) as unknown as Promise<PdfPageLike>,
    // PDFDocumentProxy 本身不负责终止 worker/range 传输，必须销毁 loading task。
    destroy: () => loadingTask.destroy(),
  } satisfies PdfDocumentLike
}

type PdfRangeTransportConstructor = typeof import('pdfjs-dist').PDFDataRangeTransport

async function createFileRangeTransport(Transport: PdfRangeTransportConstructor, file: File, rangeChunkBytes: number) {
  const initialData = new Uint8Array(await file.slice(0, Math.min(file.size, rangeChunkBytes)).arrayBuffer())
  return new class extends Transport {
    private aborted = false

    constructor() {
      // PDF.js 需要首段数据才能开始后续 range 请求，否则会一直等待全量流。
      // 本传输不推送 progressiveRead，余下内容全部由 requestDataRange 按需读取。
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

function normalizeRangeChunkBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 16 * 1024 * 1024
  return Math.min(16 * 1024 * 1024, Math.max(64 * 1024, Math.floor(value)))
}

function pdfJsAssetUrl(path: string) {
  const basePath = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : `${import.meta.env.BASE_URL}pdfjs/`
  return new URL(`${basePath}${path}`, globalThis.location?.href ?? import.meta.url).toString()
}
