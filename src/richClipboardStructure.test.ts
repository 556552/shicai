import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { htmlToMarkdown } from './richClipboard'
import { MarkdownDisplay } from './MarkdownDisplay'

const parserPackage = '@mixmark-io/domino'
const { createDocument } = await import(parserPackage) as { createDocument: (source: string) => Document }
beforeEach(() => vi.stubGlobal('DOMParser', class { parseFromString(value: string) { return createDocument(value) } }))
afterEach(() => vi.unstubAllGlobals())

describe('rich clipboard document structure', () => {
  it('keeps separate paragraphs in a list item before and after its nested list', () => {
    const text = htmlToMarkdown('<ul><li><p>第一段</p><p><strong>第二段</strong></p><ul><li>子项</li></ul><p>尾段</p></li><li>下一项</li></ul>').text
    expect(text).toMatch(/第一段\n[ \t]*\n +\*\*第二段\*\*/)
    expect(text).toMatch(/子项\n[ \t]*\n +尾段/)
  })

  it('retains checked and unchecked task markers wrapped in list paragraphs', () => {
    const text = htmlToMarkdown('<ul><li><p><input type="checkbox" checked disabled>完成项</p></li><li><p><input type="checkbox" disabled>待办项</p></li></ul>').text
    expect(text).toContain('[x] 完成项')
    expect(text).toContain('[ ] 待办项')
  })

  it('keeps block structure and task state inside unmerged table cells', () => {
    const text = htmlToMarkdown('<table onclick="bad()"><tr><th>内容</th></tr><tr><td><p>段落甲</p><p>段落乙</p><ol start="3"><li>第三步</li><li><input type="checkbox" checked onclick="bad()">确认</li></ol><pre><code class="language-js" style="color:red">const x = 1;\nconst y = 2;</code></pre></td></tr></table>').text
    const document = createDocument(text)
    expect(document.querySelectorAll('td p')).toHaveLength(2)
    expect(document.querySelector('td ol')?.getAttribute('start')).toBe('3')
    expect(document.querySelector('td input')?.getAttribute('type')).toBe('checkbox')
    expect(document.querySelector('td input')?.hasAttribute('checked')).toBe(true)
    expect(document.querySelector('td input')?.hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('td code')?.getAttribute('class')).toBe('language-js')
    expect(document.querySelector('td pre')?.textContent).toBe('const x = 1;\nconst y = 2;')
    expect(text).not.toMatch(/onclick|style=/)
  })

  it('preserves literal code whitespace and symbols while normalizing the surrounding document', () => {
    const source = 'const hidden = "\u200b";\n\n\n  x² **literal**'
    const text = htmlToMarkdown(`<p>前文</p><table><tr><th>代码</th></tr><tr><td><pre><code>${source}</code></pre></td></tr></table><p>尾文</p>`).text
    expect(createDocument(text).querySelector('pre code')?.textContent).toBe(source)
    const rendered = createDocument(renderToStaticMarkup(createElement(MarkdownDisplay, { source: text, config: { highlightCode: false } })))
    expect(rendered.querySelectorAll('td pre code')).toHaveLength(1)
    expect(rendered.querySelector('td pre code')?.textContent).toBe(source)
  })

  it('restores highlighted table code as semantic text when reopening pasted HTML', () => {
    const text = htmlToMarkdown('<table><tr><th>代码</th></tr><tr><td><pre><code class="language-js"><span>alpha</span>\n\n\n<span>omega\u200d</span></code></pre></td></tr></table>').text
    const rendered = createDocument(renderToStaticMarkup(createElement(MarkdownDisplay, { source: text, config: { highlightCode: false } })))
    expect(rendered.querySelectorAll('td pre code')).toHaveLength(1)
    expect(rendered.querySelector('td pre code')?.textContent).toBe('alpha\n\n\nomega\u200d')
    expect(rendered.querySelector('.display-code-language')?.textContent).toBe('js')
  })
})