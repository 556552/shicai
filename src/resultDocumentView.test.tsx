import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildDisplayItem } from './displayEngine'
import { ResultDocumentItem } from './resultDocumentView'

describe('result document view', () => {
  it('uses the same complexity fallback as card view', () => {
    const source = Array.from({ length: 2100 }, (_, index) => `- 第 ${index + 1} 项`).join('\n')
    const display = buildDisplayItem({ id: 'large-document', index: 0, itemType: 'text', text: source })
    const html = renderToStaticMarkup(createElement(ResultDocumentItem, {
      actionsOpen: false,
      display,
      markdownConfig: { maxRenderChars: 100_000 },
      onActionsOpenChange: vi.fn(),
      rawText: source,
      safeRenderer: false,
    }))

    expect(html).toContain('正文结构较复杂，已显示完整原文')
    expect(html).toContain('尝试排版')
    expect(html).toContain('result-document-raw')
  })
})
