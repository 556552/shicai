export type PdfRenderWorkerPage = {
  blob: Blob
  height: number
  pageNumber: number
  width: number
}

export type PdfRenderWorkerText = {
  content: string
  extractedTextPages: number
  pageCount: number
  textLength: number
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
      type: 'extractText'
    }
  | {
      sourceId: string
      type: 'release'
    }

export type PdfRenderWorkerResponse =
  | { pageCount: number; requestId: number; type: 'registered' }
  | { pageNumber: number; requestId: number; type: 'progress' }
  | { pages: PdfRenderWorkerPage[]; requestId: number; type: 'rendered' }
  | { requestId: number; text: PdfRenderWorkerText; type: 'textExtracted' }
  | { error: string; requestId: number; type: 'error' }
