import { describe, expect, it } from 'vitest'
import type { PdfPageImage } from './documentImportCropGeometry'
import { currentPdfPage, pdfPageCache } from './documentPdfPageCache'

function page(pageNumber: number): PdfPageImage {
  return {
    id: String(pageNumber), pageNumber, sourceId: 'source', sourceFileName: 'source.pdf',
    width: 800, height: 1200, requestedScale: 2, renderScale: 1.5,
    file: new File([new Uint8Array(16)], 'page.webp'), previewUrl: 'blob:page-' + pageNumber,
  }
}

describe('PDF page cache', () => {
  it('keeps complete page metadata while limiting image count and bytes', () => {
    const originals = Array.from({ length: 500 }, (_, index) => page(index + 1))
    for (const [limit, bytes, kept] of [[4, 1024, 4], [12, 64, 4], [12, 1, 1]]) {
      const released: PdfPageImage[] = []
      const pages = originals.map(pdfPageCache(limit, (batch) => released.push(...batch), undefined, bytes))
      expect(pages.filter((entry) => entry.file)).toEqual(originals.slice(0, kept))
      expect(released).toEqual(originals.slice(kept))
      const metadata = (entry: typeof pages[number]) => ({ ...entry, file: undefined, previewUrl: undefined })
      expect(pages.map(metadata)).toEqual(originals.map(metadata))
      expect(pages.slice(kept).every((entry) => !entry.previewUrl && !entry.file)).toBe(true)
    }
  })

  it('pins the selected page even when it alone exceeds the byte budget', () => {
    const active = page(10)
    const released: PdfPageImage[] = []
    const retain = pdfPageCache(1, (batch) => released.push(...batch), active, 1)
    const pages = [page(1), page(2), active].map(retain)
    expect(currentPdfPage({ pages, activePageId: '10' })).toBe(active)
    expect(released.map((entry) => entry.pageNumber)).toEqual([1, 2])
    expect(pages.map(retain)).toEqual(pages)
    expect(released).toHaveLength(2)
  })
})