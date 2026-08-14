import { describe, expect, it } from 'vitest'
import materialDetailSource from './modules/materialDetailDialog.tsx?raw'
import resultViewSource from './resultView.tsx?raw'

describe('material detail display contract', () => {
  it('offers safe automatic, Markdown and raw text detail modes', () => {
    expect(materialDetailSource).toContain('displayMode="card"')
    expect(materialDetailSource).toContain('richTextPreview')
    expect(materialDetailSource).toContain('textViewMode={textViewMode}')
    expect(materialDetailSource).toContain("{ value: 'raw', label: '原文' }")
    expect(resultViewSource).toContain("textViewMode === 'raw'")
    expect(resultViewSource).toContain('forcedMarkdownDisplayConfig(itemMarkdownConfig)')
    expect(resultViewSource).toContain('richTextPreviewMarkdownConfig(itemMarkdownConfig)')
  })
})
