export type PdfRenderWorkerPage = {
  blob: Blob
  height: number
  pageNumber: number
  width: number
}

// Keep a malformed or unusually large PDF page from allocating an unbounded
// canvas. 32M RGBA pixels is about 128 MiB before PDF.js and browser overhead.
export const PDF_RENDER_MAX_PIXELS = 32_000_000
export const PDF_RENDER_MAX_DIMENSION = 8_192

export function constrainedPdfRenderSize(width: number, height: number) {
  const requestedWidth = Number.isFinite(width) && width > 0 ? width : 1
  const requestedHeight = Number.isFinite(height) && height > 0 ? height : 1
  const pixelScale = Math.sqrt(PDF_RENDER_MAX_PIXELS / (requestedWidth * requestedHeight))
  const dimensionScale = Math.min(
    PDF_RENDER_MAX_DIMENSION / requestedWidth,
    PDF_RENDER_MAX_DIMENSION / requestedHeight,
  )
  const scaleFactor = Math.min(1, pixelScale, dimensionScale)
  return {
    height: Math.max(1, Math.ceil(requestedHeight * scaleFactor)),
    scaleFactor,
    width: Math.max(1, Math.ceil(requestedWidth * scaleFactor)),
  }
}

export type PdfRenderWorkerRequest =
  | {
      file: File
      rangeChunkBytes: number
      requestId: number
      sourceId: string
      type: 'register'
    }
  | {
      background: string
      mimeType: 'image/png' | 'image/webp'
      pageNumbers: number[]
      quality: number
      requestId: number
      scale: number
      sourceId: string
      type: 'render'
    }
  | {
      sourceId: string
      type: 'release'
    }

export type PdfRenderWorkerResponse =
  | { pageCount: number; requestId: number; type: 'registered' }
  | { pageNumber: number; requestId: number; type: 'progress' }
  | { pages: PdfRenderWorkerPage[]; requestId: number; type: 'rendered' }
  | { error: string; requestId: number; type: 'error' }
