import { describe, expect, it } from 'vitest'
import materialDetailSource from './modules/materialDetailDialog.tsx?raw'
import resultViewSource from './resultView.tsx?raw'

describe('material detail display contract', () => {
  it('always opens mixed materials as a formatted rich-text card', () => {
    expect(materialDetailSource).toContain('displayMode="card"')
    expect(materialDetailSource).toContain('richTextPreview')
    expect(resultViewSource).toContain('const isExpanded = !richTextPreview && expandedKeys.has(cardKey)')
    expect(resultViewSource).toContain('richTextPreviewMarkdownConfig(itemMarkdownConfig)')
  })
})
