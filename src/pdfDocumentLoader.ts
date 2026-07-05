import { ensurePdfRuntimeCompatibility } from './pdfRuntimeCompat'

const PDF_WORKER_CACHE_VERSION = 'legacy-polyfill-20260706'

export type PdfViewportLike = {
  width: number
  height: number
}

export type PdfPageLike = {
  getViewport: (params: { scale: number }) => PdfViewportLike
  render: (params: {
    background?: string
    canvas: HTMLCanvasElement
    canvasContext: CanvasRenderingContext2D
    viewport: PdfViewportLike
  }) => { promise: Promise<void> }
}

export type PdfDocumentLike = {
  numPages: number
  getPage: (pageNumber: number) => Promise<PdfPageLike>
  destroy?: () => Promise<void>
}

export async function loadPdfDocument(content: ArrayBuffer) {
  ensurePdfRuntimeCompatibility()
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const workerUrl = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url)
  workerUrl.searchParams.set('v', PDF_WORKER_CACHE_VERSION)
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.toString()
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(content),
    isImageDecoderSupported: false,
    isOffscreenCanvasSupported: false,
    useSystemFonts: true,
  })
  return loadingTask.promise as unknown as Promise<PdfDocumentLike>
}
