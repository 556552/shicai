import { describe, expect, it } from 'vitest'
import dialogSource from './DocumentImportDialog.tsx?raw'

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
})
