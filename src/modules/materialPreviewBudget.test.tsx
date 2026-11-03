import { createElement } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownDisplay } from '../MarkdownDisplay'
import { markdownRenderDecision } from '../displayEngine'
import { prepareMarkdownDisplaySource } from '../markdownUtils'
import { materialListFormattedPreview, type MaterialItem } from './appSupport'
import { MaterialListRow } from './materialListRow'

const noop = () => undefined
function row(value: string, component = MaterialListRow) {
  const item = { id: 1, title: '数学资料', value, itemType: 'text', enabled: true, weight: 1 } as MaterialItem
  return { item, html: renderToString(createElement(component, { item, selected: false, editing: false, onOpen: noop, onCancelEdit: noop, onDelete: noop, onEdit: noop, onFavorite: noop, onPin: noop, onSave: noop, onSelect: noop, onToggle: noop })) }
}

describe('列表富预览预算', () => {
  it.each(['**重点** ' + ' $x$ '.repeat(64) + '完整末尾', '**重点** ' + 'x_1^2 = 1；'.repeat(64) + '完整末尾', '**长正文**\n' + '正文\n'.repeat(1000)])('超限只降级排版，保留当前预览全部内容与详情入口', (value) => {
    const { item, html } = row(value)
    const preview = materialListFormattedPreview(item)
    expect(html).toContain(renderToStaticMarkup(createElement('div', { className: 'material-formatted-preview-plain' }, preview)))
    expect(html).toContain('查看素材详情：数学资料')
    expect(html).not.toContain('class="katex')
  })
  it('复用公式扫描器的可选上限，默认完整详情仍渲染相同公式', () => {
    const source = '**重点** ' + ' $x$ '.repeat(64) + '完整末尾'
    const prepared = prepareMarkdownDisplaySource(source)
    expect(markdownRenderDecision(prepared, 'mixed', undefined, { force: true, maxMathExpressions: 24 }).render).toBe(false)
    expect(markdownRenderDecision(prepared, 'mixed', undefined, { force: true }).render).toBe(true)
    const detail = renderToStaticMarkup(createElement(MarkdownDisplay, { source }))
    expect(detail).toContain('class="katex')
    expect(detail).toContain('完整末尾')
  })
  it.each([undefined, Number.NaN, Number.POSITIVE_INFINITY, 100_000])('预览参数不能放宽完整详情的公式硬上限：%s', (maxMathExpressions) => {
    const source = '$x$ '.repeat(2001)
    const decision = markdownRenderDecision(source, 'mixed', undefined, { force: true, allowComplex: true, maxMathExpressions })
    expect(decision).toEqual({ render: false, reason: 'complexity', canForce: false })
  })
  it('公式数量边界包含允许的最后一个表达式', () => {
    expect(markdownRenderDecision('$x$ '.repeat(24), 'mixed', undefined, { force: true, maxMathExpressions: 24 }).render).toBe(true)
    expect(markdownRenderDecision('$x$ '.repeat(25), 'mixed', undefined, { force: true, maxMathExpressions: 24 }).render).toBe(false)
  })
  it('轻量预览首次挂载等待模块时保留可读正文', async () => {
    // 新 lazy 实例确保验证冷加载，不依赖前序用例是否已经解析模块。
    vi.resetModules()
    const { MaterialListRow: ColdMaterialListRow } = await import('./materialListRow')
    const value = '**完整正文** [来源](https://example.test)'
    const { item, html } = row(value, ColdMaterialListRow)
    expect(html).toContain(renderToStaticMarkup(createElement('div', { className: 'material-formatted-preview-plain' }, materialListFormattedPreview(item))))
    expect(html).not.toContain('正在整理预览')
  })
  it('轻量预览照常进入原Markdown路径', () => {
    for (const source of ['**加粗**', '# 标题\n\n正文', '[参考](https://example.test)', '**公式** $x_1^2$']) {
      expect(row(source).html).toMatch(/<!--\$!-->|class="display-markdown"/)
    }
  })
})