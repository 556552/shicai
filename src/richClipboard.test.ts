import { describe, expect, it } from 'vitest'
import { htmlToMarkdown, richClipboardResult } from './richClipboard'

describe('rich clipboard conversion', () => {
  it('recovers TeX annotations instead of flattening rendered fractions', () => {
    const result = htmlToMarkdown(`
      <h2>第4题</h2>
      <p>年均增长25%，两年就是连续乘两次1.25：</p>
      <span class="katex-display"><span class="katex">
        <span class="katex-mathml"><math display="block"><semantics>
          <mrow><mfrac><mn>15625</mn><msup><mn>1.25</mn><mn>2</mn></msup></mfrac></mrow>
          <annotation encoding="application/x-tex">2021年=\\frac{15625}{1.25^2}=10000</annotation>
        </semantics></math></span>
        <span class="katex-html">flattened duplicate</span>
      </span></span>
    `)

    expect(result.mathCount).toBe(1)
    expect(result.text).toContain('# 第4题')
    expect(result.text).toContain('$$\n2021年=\\frac{15625}{1.25^2}=10000\n$$')
    expect(result.text).not.toContain('flattened duplicate')
  })

  it('preserves headings, lists, tables, links and code from rich HTML', () => {
    const result = htmlToMarkdown(`
      <h1>报告</h1>
      <ul><li><strong>重点</strong></li></ul>
      <table><thead><tr><th>年份</th><th>数量</th></tr></thead><tbody><tr><td>2024</td><td>100</td></tr></tbody></table>
      <pre><code class="language-js">const value = 1</code></pre>
      <p><a href="https://example.com">来源</a></p>
    `)

    expect(result.text).toContain('# 报告')
    expect(result.text).toContain('- **重点**')
    expect(result.text).toContain('| 年份 | 数量 |')
    expect(result.text).toContain('```js\nconst value = 1\n```')
    expect(result.text).toContain('[来源](https://example.com)')
  })

  it('uses renderer-compatible strikethrough and preserves significant Unicode whitespace', () => {
    const result = htmlToMarkdown('<p><del>删除</del> <s>旧值</s> A&nbsp;B\u200bC\ufeffD<br>硬换行  </p>')

    expect(result.text).toContain('~~删除~~')
    expect(result.text).toContain('~~旧值~~')
    expect(result.text).toContain('A BCD')
    expect(result.text).toContain('D  \n硬换行')
    expect(result.text).not.toMatch(/(^|[^~])~删除~([^~]|$)/)
  })

  it('falls back to plain text when rich HTML is unavailable', () => {
    const result = richClipboardResult({
      getData: (type) => type === 'text/plain' ? '普通文本' : '',
    })

    expect(result).toEqual({ text: '普通文本', usedHtml: false, structured: false, mathCount: 0 })
  })

  it('prefers ChatGPT copy-button Markdown over messier HTML conversion', () => {
    const result = richClipboardResult({
      getData: (type) => type === 'text/plain'
        ? '# 增长率\n\n两年总增长是 $(1+r)^2-1$。'
        : '<div><div><h1>增长率</h1><div><p>两年总增长是 (1+r)^2-1。</p></div></div></div>',
    })

    expect(result.usedHtml).toBe(false)
    expect(result.text).toContain('# 增长率')
    expect(result.text).toContain('$(1+r)^2-1$')
  })

  it('recovers MathJax v3 containers and isolated KaTeX visual layers', () => {
    const mathjax = htmlToMarkdown(`
      <mjx-container data-tex="\\frac{1}{2}" display="true"></mjx-container>
      <span class="katex-html" aria-label="x^2">x²</span>
    `)
    expect(mathjax.text).toContain('\\frac{1}{2}')
    expect(mathjax.text).toContain('x')
    expect(mathjax.mathCount).toBeGreaterThanOrEqual(1)
  })

  it('strips ChatGPT code gutter line numbers and keeps the language fence', () => {
    const result = htmlToMarkdown(`
      <pre><code class="language-js">const value = 1</code></pre>
      <table>
        <tr><td>1</td><td>const a = 1</td></tr>
        <tr><td>2</td><td>const b = 2</td></tr>
      </table>
    `)
    expect(result.text).toContain('```js\nconst value = 1\n```')
    expect(result.text).toContain('const a = 1')
    expect(result.text).not.toMatch(/```[\s\S]*\n1\nconst a = 1/)
  })

  it('keeps callouts, mid-start ordered lists and headerless tables', () => {
    const result = htmlToMarkdown(`
      <div class="warning">不要把现期当基期</div>
      <ol start="3"><li>第三步</li><li>第四步</li></ol>
      <table><tr><td>年份</td><td>数量</td></tr><tr><td>2024</td><td>100</td></tr></table>
    `)
    expect(result.text).toContain('> **警告**')
    expect(result.text).toContain('不要把现期当基期')
    expect(result.text).toContain('<ol start="3">')
    expect(result.text).toContain('| 年份 | 数量 |')
  })

  it('falls back before parsing rich HTML above the configured byte limit', () => {
    const result = richClipboardResult({
      getData: (type) => type === 'text/plain' ? '安全纯文本' : '<p>超大富文本</p>',
    }, 8)

    expect(result).toEqual({
      text: '安全纯文本',
      usedHtml: false,
      structured: false,
      mathCount: 0,
      htmlTooLarge: true,
    })
  })
})
