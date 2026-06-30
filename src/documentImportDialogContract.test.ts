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
})
