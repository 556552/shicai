export type PdfRenderWorkerPage = {
  blob: Blob
  height: number
  pageNumber: number
  scale: number
  width: number
}

// Keep a malformed or unusually large PDF page from allocating an unbounded
// canvas. 32M RGBA pixels is about 128 MiB before PDF.js and browser overhead.
export const PDF_RENDER_MAX_PIXELS = 32_000_000
export const PDF_RENDER_MAX_DIMENSION = 8_192

export function constrainedPdfRenderSize(width: number, height: number) {
  const requestedWidth = Math.ceil(Number.isFinite(width) && width > 0 ? width : 1)
  const requestedHeight = Math.ceil(Number.isFinite(height) && height > 0 ? height : 1)
  // 先按整数画布计算，再向下取整受限尺寸，避免 ceil 将结果推过像素预算。
  const requestedPixels = requestedWidth * requestedHeight
  const pixelScale = Number.isFinite(requestedPixels)
    ? Math.sqrt(PDF_RENDER_MAX_PIXELS / requestedPixels)
    : Math.sqrt(PDF_RENDER_MAX_PIXELS / requestedWidth) / Math.sqrt(requestedHeight)
  const scaleFactor = Math.min(
    1,
    pixelScale,
    PDF_RENDER_MAX_DIMENSION / requestedWidth,
    PDF_RENDER_MAX_DIMENSION / requestedHeight,
  )
  return {
    height: Math.max(1, Math.floor(requestedHeight * scaleFactor)),
    scaleFactor,
    width: Math.max(1, Math.floor(requestedWidth * scaleFactor)),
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
      requestId: number
      sourceId: string
      type: 'cancel'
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
