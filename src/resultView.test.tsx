import { Children, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildDisplayItem, displayCopyText } from './displayEngine'
import { DisplayCardErrorFallback } from './resultView'
import resultViewSource from './resultView.tsx?raw'

describe('result view fallback', () => {
  it('keeps the complete source and wires the copy action after a renderer failure', () => {
    const source = '标题\n\n正文 **保持原样**\n<script>示例</script>'
    const display = buildDisplayItem({ id: 'broken-renderer', index: 2, text: source, itemType: 'text' })
    const onCopy = vi.fn()
    const fallback = DisplayCardErrorFallback({ display, onCopy })
    const html = renderToStaticMarkup(fallback)

    expect(html).toContain('展示失败，已切换原文')
    expect(html).toContain('复制原文')
    expect(html).toContain('&lt;script&gt;示例&lt;/script&gt;')
    expect(displayCopyText(display)).toBe(source)
    expect(hasClickHandler(fallback, onCopy)).toBe(true)
  })

  it('cleans up the deferred worker result reset when the mode changes', () => {
    expect(resultViewSource).toContain('return () => window.clearTimeout(resetTimer)')
  })
})

function hasClickHandler(node: ReactNode, callback: () => void): boolean {
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return false
  if (node.props.onClick === callback) return true
  return Children.toArray(node.props.children).some((child) => hasClickHandler(child, callback))
}
