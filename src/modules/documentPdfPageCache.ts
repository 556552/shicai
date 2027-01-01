import type { PdfPageImage } from './documentImportCropGeometry'

export type PdfPageEntry = PdfPageImage | (Omit<PdfPageImage, 'file' | 'previewUrl'> & { file?: undefined; previewUrl?: undefined })

export function pdfPageMetadata(page: PdfPageImage): PdfPageEntry {
  return { ...page, file: undefined, previewUrl: undefined }
}

export function currentPdfPage(source: { pages: PdfPageEntry[]; activePageId: string }) {
  const page = source.pages.find((entry) => entry.id === source.activePageId) ?? source.pages[0]
  return page?.file ? page : null
}

// 页数约束解码压力，字节约束压缩图。当前页始终保留，其余页只需来源和原始倍率即可恢复。
export function pdfPageCache(
  pageLimit: number,
  release: (pages: PdfPageImage[]) => void,
  active?: PdfPageImage,
  byteLimit = Math.max(1, Number(import.meta.env.VITE_PDF_PAGE_CACHE_BYTES) || 16 * 1024 * 1024),
) {
  let count = active ? 1 : 0
  let bytes = active?.file.size ?? 0
  return (page: PdfPageEntry): PdfPageEntry => {
    if (!page.file || page === active) return page
    if (count && (count >= pageLimit || bytes + page.file.size > byteLimit)) {
      release([page])
      return pdfPageMetadata(page)
    }
    count++
    bytes += page.file.size
    return page
  }
}