import { describe, expect, it } from 'vitest'
import materialDetailSource from './modules/materialDetailDialog.tsx?raw'
import resultViewSource from './resultView.tsx?raw'
import richCopySource from './richCopy.ts?raw'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const mediaResultImageStyles = readFileSync(
  new URL('./styles/apple-media-result-images.css', import.meta.url),
  'utf8',
)
const primitiveStyles = readFileSync(
  new URL('./styles/apple-primitives.css', import.meta.url),
  'utf8',
)
const resultStyles = readFileSync(
  new URL('./styles/apple-results.css', import.meta.url),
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
    expect(resultViewSource).toContain('allowComplexMarkdown={richTextPreview || textViewMode === \'markdown\'}')
    expect(resultViewSource).toContain('allowComplexMarkdown={allowComplexMarkdown}')
    expect(resultViewSource).toContain('markdownFallbackNotice(markdownDecision)')
    expect(resultViewSource).toContain('DisplayPlainBody')
    expect(resultViewSource).toContain("display.kind !== 'code'")
    expect(materialDetailSource).toContain('material-detail-copy-source')
    expect(materialDetailSource).toContain('displayVisibleCopyText(display, detailDisplayConfig)')
    expect(materialDetailSource).toContain('复制无损正文')
    expect(richCopySource).toContain('.display-code-lines')
    expect(richCopySource).toContain('richPlainFromElement')
    expect(richCopySource).toContain('visibleMarkdownCopyText')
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

  it('lets the detail overlay grow with the window instead of a 640px reading column', () => {
    expect(materialDetailSource).toContain("import './resizableOverlayStyleLoader'")
    expect(materialDetailSource).toContain('useResizableOverlay')
    expect(materialDetailSource).toContain('最大化弹层')
    expect(mediaResultImageStyles).not.toMatch(/\.material-detail-preview-stack .media-result-images\.count-1 \{[^}]*640px/)
    expect(resultStyles).toContain('.material-detail-preview-stack .display-markdown')
    expect(resultStyles).not.toMatch(/\.material-detail-preview-stack \.display-markdown \{[^}]*640px/)
  })

  it('centers the outline sheet instead of pinning it to the bottom edge', () => {
    expect(materialDetailSource).toContain('placement="center"')
    expect(materialDetailSource).toContain('material-text-outline-close')
    expect(materialDetailSource).toContain('onClose={() => setOpenOutlineSheetKey(null)}')
    const centerBlock = primitiveStyles.slice(
      primitiveStyles.indexOf('.native-sheet-overlay.native-sheet-overlay-center'),
      primitiveStyles.indexOf('.native-dialog,', primitiveStyles.indexOf('.native-sheet-overlay.native-sheet-overlay-center')),
    )
    expect(centerBlock).toContain('align-items: center')
  })
})
