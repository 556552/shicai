import { describe, expect, it } from 'vitest'
import materialDetailSource from './modules/materialDetailDialog.tsx?raw'
import resultViewSource from './resultView.tsx?raw'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const mediaResultImageStyles = readFileSync(
  new URL('./styles/apple-media-result-images.css', import.meta.url),
  'utf8',
)

describe('material detail display contract', () => {
  it('offers safe automatic, Markdown and raw text detail modes', () => {
    expect(materialDetailSource).toContain('displayMode="card"')
    expect(materialDetailSource).toContain('richTextPreview')
    expect(materialDetailSource).toContain('textViewMode={textViewMode}')
    expect(materialDetailSource).toContain("{ value: 'raw', label: '原文' }")
    expect(resultViewSource).toContain("textViewMode === 'raw'")
    expect(resultViewSource).toContain('forcedMarkdownDisplayConfig(itemMarkdownConfig)')
    expect(resultViewSource).toContain('richTextPreviewMarkdownConfig(itemMarkdownConfig)')
    expect(resultViewSource).toContain('DisplayPlainBody')
    expect(resultViewSource).toContain("display.kind !== 'code'")
  })

  it('lays out gallery images as a grid instead of unstyled system buttons', () => {
    expect(resultViewSource).toContain("styles/apple-media-result-images.css")
    expect(mediaResultImageStyles).toContain('.media-result-images {')
    expect(mediaResultImageStyles).toContain('appearance: none')
    expect(mediaResultImageStyles).toContain('grid-template-rows: auto auto')
    expect(mediaResultImageStyles).toContain('object-fit: contain')
    expect(mediaResultImageStyles).toContain('.material-detail-preview-stack .media-result-images')
    expect(mediaResultImageStyles).toContain('max-height: none')
  })
})
