import { Children, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildDisplayItem, displayCopyText } from './displayEngine'
import { DisplayCardErrorFallback, TextResultPreview } from './resultView'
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

describe('compact fullscreen text fallback', () => {
  it.each([
    [120, true, 'compact', 'auto', 'card'],
    [1000, true, 'compact', 'auto', 'card'],
    [120, false, 'compact', 'auto', 'list'],
    [120, true, 'standard', 'auto', 'list'],
    [120, true, 'compact', 'list', 'list'],
  ] as const)('renders %i plain results (fullscreen=%s, density=%s, requested=%s) as %s', (count, fullscreen, density, displayMode, expectedMode) => {
    // 仅渲染首条，仍按完整结果数选布局，覆盖分页后的纯文本回退。
    const html = renderToStaticMarkup(<TextResultPreview items={Array(count).fill('7')} visibleLimit={1} fullscreen={fullscreen} density={density} displayMode={displayMode} />)
    expect(html.match(/^<div class="([^"]+)"/)?.[1].split(' ')).toContain(`mode-${expectedMode}`)
  })

  it.each([
    [24, true, 'card', true], [120, true, 'card', true],
    [24, false, 'card', false], [120, true, 'list', false],
  ] as const)('applies fixed columns to %i fallback results only in fullscreen cards', (count, fullscreen, displayMode, fixed) => {
    const html = renderToStaticMarkup(<TextResultPreview items={Array(count).fill('7')} fullscreen={fullscreen} density="compact" displayMode={displayMode} columnCount={20} />)
    expect(html.includes('grid-template-columns:repeat(20, minmax(0, 1fr))')).toBe(fixed)
  })

  it('preserves automatic document reading in compact fullscreen', () => {
    const html = renderToStaticMarkup(<TextResultPreview items={['# 实施结果\n\n- 保留原文\n- 支持链接']} fullscreen density="compact" />)
    expect(html.match(/^<div class="([^"]+)"/)?.[1].split(' ')).toContain('mode-document')
  })
})

function hasClickHandler(node: ReactNode, callback: () => void): boolean {
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return false
  if (node.props.onClick === callback) return true
  return Children.toArray(node.props.children).some((child) => hasClickHandler(child, callback))
}
