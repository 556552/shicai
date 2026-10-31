import { Children, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildDisplayItem, displayCopyText } from './displayEngine'
import { DisplayCardErrorFallback, MediaResultGrid, TextResultPreview } from './resultView'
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

  it.each([
    ['comfortable', undefined], ['standard', undefined], ['presentation', undefined],
    ['compact', undefined], ['compact', 10], ['compact', 50],
  ] as const)('shows source directly without toggles in fullscreen (density=%s, columns=%s)', (density, columnCount) => {
    // 单行数字曾被标题去重隐藏；多行长文应保留完整原文，展开状态不再改变全屏卡片。
    const sources = ['2', '原文标题\n\n' + Array.from({ length: 12 }, (_, index) => `第 ${index + 1} 行正文 **保持原样**`).join('\n')]
    const payload = {
      version: 1,
      sequence: [1, 2],
      items: Object.fromEntries(sources.map((text, index) => [String(index + 1), { itemId: index + 1, itemType: 'text' as const, title: null, text, assetIds: [] }])),
    }
    for (const expandedKeys of [new Set<string>(), new Set(['text-0', 'text-1', 'media-0', 'media-1'])]) {
      for (const view of [
        <TextResultPreview items={sources} fullscreen density={density} displayMode="card" columnCount={columnCount} expandedKeys={expandedKeys} />,
        <MediaResultGrid payload={payload} assets={[]} visibleLimit={2} fullscreen density={density} displayMode="card" columnCount={columnCount} expandedKeys={expandedKeys} />,
      ]) {
        const html = renderToStaticMarkup(view)
        for (const source of sources) expect(html).toContain(`<pre class="display-raw-text">${source}</pre>`)
        expect(html).not.toContain('result-expand-button')
        expect(html).not.toContain('查看原文')
        expect(html).not.toContain('收起原文')
      }
    }
  })

  it.each(['comfortable', 'standard', 'compact', 'presentation'] as const)('keeps inline source toggles for %s previews', (density) => {
    const html = renderToStaticMarkup(<TextResultPreview items={['编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库']} density={density} displayMode="card" />)
    expect(html).toContain('result-expand-button')
    expect(html).toContain('查看原文')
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
