import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { htmlToMarkdown } from './richClipboard'
import { MarkdownDisplay } from './MarkdownDisplay'

const parserPackage = '@mixmark-io/domino'
const { createDocument } = await import(parserPackage) as { createDocument: (source: string) => Document }
beforeEach(() => vi.stubGlobal('DOMParser', class { parseFromString(value: string) { return createDocument(value) } }))
afterEach(() => vi.unstubAllGlobals())

describe('合并单元格公式保真', () => {
  it.each([
    '\\begin{aligned}a&=b\\end{aligned}',
    '\\begin{aligned}\na&=b\\\\\nc&=d\n\\end{aligned}',
    '\\begin{matrix}a&b\\\\c&d\\end{matrix}',
  ])('保留合并格中的公式环境和周围表格结构：%s', (tex) => {
    const converted = htmlToMarkdown(`<table><tr><td colspan="2">前文<span class="katex-display" data-tex="${tex}"></span>后文</td></tr></table><p>表格后的尾部</p>`)
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source: converted.text, config: { highlightCode: false } }))
    expect(converted.text.trimStart()).toMatch(/^<table>/)
    expect(converted.mathCount).toBe(1)
    expect(converted.text.trimEnd()).toMatch(/表格后的尾部$/)
    expect(html.match(/class="katex"/g)).toHaveLength(1)
    expect(html.indexOf('class="katex"')).toBeGreaterThan(html.indexOf('<td'))
    expect(html.indexOf('class="katex"')).toBeLessThan(html.indexOf('</td>'))
    expect(html).not.toContain('katex-error')
  })

  it.each(['katex', 'katex-display'])('在原单元格渲染 %s 公式，不在表格之后追加重复公式', (className) => {
    const converted = htmlToMarkdown(`<table><tr><td colspan="2">前文<span class="${className}" data-tex="\\frac{a}{b}"></span>后文</td></tr></table><p>表格后的尾部</p>`)
    const html = renderToStaticMarkup(createElement(MarkdownDisplay, { source: converted.text, config: { highlightCode: false } }))
    expect(converted.mathCount).toBe(1)
    expect(converted.text.trimEnd()).toMatch(/表格后的尾部$/)
    expect(html.match(/class="katex"/g)).toHaveLength(1)
    expect(html.indexOf('class="katex"')).toBeGreaterThan(html.indexOf('<td'))
    expect(html.indexOf('class="katex"')).toBeLessThan(html.indexOf('</td>'))
    expect(html.includes('class="katex-display"')).toBe(className === 'katex-display')
  })
})