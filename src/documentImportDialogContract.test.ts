import { describe, expect, it } from 'vitest'
import dialogSource from './DocumentImportDialog.tsx?raw'
import appSource from './App.tsx?raw'

describe('document import dialog contract', () => {
  it('renders all current PDF gallery thumbnails with per-image removal', () => {
    expect(dialogSource).toContain('pdfGalleryTarget.images.map')
    expect(dialogSource).not.toContain('pdfGalleryTarget.images.slice(0, 8)')
    expect(dialogSource).toContain('pdf-gallery-session-thumb-wrap')
    expect(dialogSource).toContain('pdf-gallery-session-thumb-remove')
    expect(dialogSource).toContain('removeItemImage(pdfGalleryTarget.id, imageIndex)')
  })

  it('keeps multi-PDF import append semantics independent from stale rendered state', () => {
    expect(dialogSource).toContain('loadPdfFile(file.fileName, file.content, jobId, !append && index === 0)')
    expect(dialogSource).toContain('replaceExisting = true')
    expect(dialogSource).toContain('replaceExisting ? [source] : [...current, source]')
    expect(dialogSource).not.toContain('!pdfSources.length')
  })

  it('keeps smart PDF slicing batched with a configurable preview capacity', () => {
    expect(dialogSource).toContain('batchAnalyzeImageRectsWithWorker(page.file, bandRects, false)')
    expect(dialogSource).toContain('batchSliceImageWithWorker(page.file, rects')
    expect(dialogSource).not.toMatch(/bandRects\.slice\(|rects\.slice\(/)
    expect(dialogSource).toContain('import.meta.env.VITE_DOCUMENT_IMPORT_MAX_ITEMS')
    expect(dialogSource).toContain('items.length + nextItems.length > MAX_DOCUMENT_IMPORT_ITEMS')
    expect(appSource).toContain('saveDocumentDraftBatches(drafts, MAX_COMPLEX_MATERIAL_ITEMS')
  })

  it('keeps document file size unlimited by default while preserving optional deployment limits', () => {
    expect(dialogSource).toContain('optionalFileSizeLimit(import.meta.env.VITE_DOCUMENT_IMPORT_MAX_FILE_BYTES)')
    expect(dialogSource).toContain('optionalFileSizeLimit(import.meta.env.VITE_DOCUMENT_IMPORT_MAX_TOTAL_BYTES)')
    expect(dialogSource).not.toContain('?? 100 * 1024 * 1024')
    expect(dialogSource).not.toContain('?? 300 * 1024 * 1024')
  })
})
