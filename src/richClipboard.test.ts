import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inlineClipboardMarkdownImages } from './clipboardMarkdownImages'
import { htmlToMarkdown, MAX_RICH_HTML_BYTES, richClipboardResult, richClipboardResultAsync, truncateUtf8ToBytes } from './richClipboard'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('rich clipboard conversion', () => {
  it('retains safe images and links in merged table cells while stripping unsafe attributes', () => {
    const text = htmlToMarkdown('<table onclick="bad()"><tr><td colspan="2"><a href="https://example.test/a" title="来源" onclick="bad()">来源</a><img src="https://example.test/a.png" alt="图片" title="图注" onerror="bad()"><a href="javascript:bad()">坏链接</a><img src="javascript:bad()"></td></tr></table>').text
    expect(text).toContain('href="https://example.test/a"')
    expect(text).toContain('src="https://example.test/a.png"')
    expect(text).toContain('alt="图片"')
    expect(text).toContain('title="图注"')
    expect(text).not.toMatch(/javascript:|onclick|onerror/)
  })

  it('preserves DIV/P code lines, empty lines and explicit trailing newlines without adding duplicates', () => {
    for (const html of ['<div>first</div><div><br></div><div>second\n</div>', '<p>first<br></p><p><br></p><p>second\n</p>']) {
      expect(htmlToMarkdown(`<pre><code>${html}</code></pre>`).text).toBe('```\nfirst\n\nsecond\n```')
    }
    expect(htmlToMarkdown('<pre><code><div>first</div>\n<div>second</div></code></pre>').text).toBe('```\nfirst\nsecond\n```')
    expect(htmlToMarkdown('<pre><code><div>a ** b</div><div>x²<br>c</div><div></div><div>d</div></code></pre>').text).toBe('```\na ** b\nx²\nc\n\nd\n```')
  })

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
      <table class="highlight">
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
    expect(result.text).toMatch(/3\.\s+第三步\n4\.\s+第四步/)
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

  it('keeps complete plaintext when oversized HTML could only produce a truncated conversion', async () => {
    const html = '<h1>标题</h1>' + '<p><strong>x</strong></p>'.repeat(3500) + '<p>必须保留的尾部</p>'
    const plain = '标题\n' + 'x'.repeat(3500) + '\n必须保留的尾部'
    const source = { getData: (mime: string) => mime === 'text/html' ? html : plain }
    for (const result of [richClipboardResult(source, 64 * 1024), await richClipboardResultAsync(source, 64 * 1024)]) {
      expect(result.text).toContain('x'.repeat(3500))
      expect(result.text).toContain('必须保留的尾部')
      expect(result).toMatchObject({ usedHtml: false, htmlTooLarge: true })
      expect(result.text).not.toContain('已截取前半部分')
    }
    const withoutPlain = richClipboardResult({ getData: (mime) => mime === 'text/html' ? html : '' }, 64 * 1024)
    expect(withoutPlain).toMatchObject({ usedHtml: true, htmlTooLarge: true })
    expect(withoutPlain.text).toContain('已截取前半部分')
  })
  it('rejects oversized plaintext before synchronous normalize', () => {
    const result = richClipboardResult({
      getData: (type) => type === 'text/plain' ? 'x'.repeat(MAX_RICH_HTML_BYTES + 1) : '',
    })

    expect(result).toEqual({
      text: '',
      usedHtml: false,
      structured: false,
      mathCount: 0,
      htmlTooLarge: true,
    })
  })

  it('truncates rich HTML by UTF-8 bytes without splitting a multibyte character', () => {
    const truncated = truncateUtf8ToBytes('你你你😀尾', 10)

    expect(truncated).toBe('你你你')
    expect(new Blob([truncated]).size).toBeLessThanOrEqual(10)
  })

  it('bounds remote image attempts and fetches duplicate URLs once', async () => {
    const failedFetch = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })))
    const uniqueImages = Array.from({ length: 30 }, (_, index) => `![${index}](https://example.com/${index}.png)`).join('\n')

    await inlineClipboardMarkdownImages(uniqueImages, failedFetch)
    expect(failedFetch).toHaveBeenCalledTimes(12)

    const duplicateFetch = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })))
    await inlineClipboardMarkdownImages([
      '![a](https://example.com/shared.png)',
      '![b](https://example.com/shared.png)',
      '![c](https://example.com/shared.png)',
    ].join('\n'), duplicateFetch)
    expect(duplicateFetch).toHaveBeenCalledOnce()
  })

  it('does not download or rewrite image syntax inside code examples', async () => {
    const fetchImage = vi.fn()
    const source = '```markdown\n![示例](https://example.com/fenced.png)\n\n\n```\n\n`![示例](https://example.com/inline.png)`'
    expect(await inlineClipboardMarkdownImages(source, fetchImage)).toEqual({ text: source, inlined: 0 })
    expect(fetchImage).not.toHaveBeenCalled()
  })

  it('keeps images inside nested fenced and multiline inline code as examples', async () => {
    const fetchImage = vi.fn(() => Promise.resolve(new Response(null, { status: 404 })))
    const examples = [
      '> ```markdown\n> ![示例](https://example.com/quoted.png)\n> ```',
      '- ```markdown\n  ![示例](https://example.com/listed.png)\n  ```',
      '>\n>     ![示例](https://example.com/indented.png)',
      '``示例\n![示例](https://example.com/multiline.png)``',
    ]
    for (const source of examples) expect(await inlineClipboardMarkdownImages(source, fetchImage)).toEqual({ text: source, inlined: 0 })
    expect(fetchImage).not.toHaveBeenCalled()
  })

  it('stops remote image work at the shared time budget', async () => {
    vi.useFakeTimers()
    const stalledFetch = vi.fn((_input: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
    }))
    const images = Array.from({ length: 20 }, (_, index) => `![${index}](https://example.com/${index}.png)`).join('\n')

    const result = inlineClipboardMarkdownImages(images, stalledFetch)
    await vi.runAllTimersAsync()

    await expect(result).resolves.toEqual({ text: images, inlined: 0, unresolvedRemoteImages: 20 })
    expect(stalledFetch).toHaveBeenCalledTimes(2)
  })

  it('cancels an image response before buffering bytes above the per-image limit', async () => {
    const cancel = vi.fn()
    const blob = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
      cancel,
    })
    const response = {
      ok: true,
      headers: new Headers({ 'content-type': 'image/png' }),
      body,
      blob,
    } as unknown as Response

    await expect(inlineClipboardMarkdownImages(
      '![large](https://example.com/large.png)',
      () => Promise.resolve(response),
    )).resolves.toEqual({ text: '![large](https://example.com/large.png)', inlined: 0, unresolvedRemoteImages: 1 })
    expect(cancel).toHaveBeenCalledOnce()
    expect(blob).not.toHaveBeenCalled()
  })

  it.each([
    ['non-success', 404, 'image/png'],
    ['non-image', 200, 'text/plain'],
  ])('cancels a %s response without consuming its stream', async (_label, status, contentType) => {
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({ cancel })
    const response = new Response(body, { status, headers: { 'content-type': contentType } })

    await expect(inlineClipboardMarkdownImages(
      '![remote](https://example.com/image.png)',
      () => Promise.resolve(response),
    )).resolves.toEqual({ text: '![remote](https://example.com/image.png)', inlined: 0, unresolvedRemoteImages: 1 })
    expect(cancel).toHaveBeenCalledOnce()
  })
})


// 使用 Turndown 既有 DOM 依赖模拟浏览器解析；不安装新运行时或接触系统剪贴板。
const parserPackage = '@mixmark-io/domino'
const parserModule: unknown = await import(parserPackage)
const { createDocument } = parserModule as { createDocument: (source: string) => Document }
describe('browser clipboard HTML fidelity', () => {
  beforeEach(() => vi.stubGlobal('DOMParser', class { parseFromString(value: string) { return createDocument(value) } }))

  it('preserves display math and keeps inline formulas inline with browser DOM normalization', () => {
    for (const className of ['katex-display', 'math-display', 'MathJax_Display']) {
      const result = htmlToMarkdown(`<p>前文</p><span class="${className}"><span class="katex"><math><semantics><annotation encoding="application/x-tex">\\frac{a}{b}</annotation></semantics></math></span></span><p>尾文</p>`)
      expect(result.text).toBe('前文\n\n$$\n\\frac{a}{b}\n$$\n\n尾文')
      expect(result.mathCount).toBe(1)
    }
    expect(htmlToMarkdown('<p>行内<span class="katex" data-tex="x^2">x²</span>公式</p>').text).toBe('行内$x^2$公式')
  })
  it('keeps continued ordered lists nested and preserves formatting instead of escaping Markdown into HTML', () => {
    const result = htmlToMarkdown('<ol start="3"><li><strong>第三步</strong><ul><li><a href="https://example.test/source">来源</a></li></ul></li><li><em>第四步</em> <code>x &lt; y</code></li></ol>')
    expect(result.text).toMatch(/^3\.\s+\*\*第三步\*\*/)
    expect(result.text).toMatch(/\n {4}-\s+\[来源\]\(https:\/\/example\.test\/source\)/)
    expect(result.text).toMatch(/\n4\.\s+\*第四步\* `x < y`/)
    expect(result.text).not.toContain('<li>')
  })
  it('keeps first-row merged cells during browser header normalization', () => {
    const text = htmlToMarkdown('<table><tr><td colspan="2"><img src="https://example.test/a.png" alt="图"></td></tr></table>').text
    expect(text).toContain('<table>')
    expect(text).toContain('colspan="2"')
    expect(text).toContain('src="https://example.test/a.png"')
  })
  it('preserves adjacent DIV paragraph and PRE BR line boundaries', () => {
    expect(htmlToMarkdown('<div>第一段</div><div>第二段</div>').text).toBe('第一段\n\n第二段')
    expect(htmlToMarkdown('<pre><code>first<br>second</code></pre>').text).toBe('```\nfirst\nsecond\n```')
  })
  it('keeps numbered data tables and recognizes explicitly marked code gutters', () => {
    const table = htmlToMarkdown('<table><tr><td>1</td><td>苹果</td></tr><tr><td>2</td><td>香蕉</td></tr></table>').text
    expect(table).toContain('| 1 | 苹果 |')
    expect(table).toContain('| 2 | 香蕉 |')
    expect(table).not.toContain('```')
    const code = htmlToMarkdown('<table class="highlight"><tr><td><span class="line-number">1</span></td><td><code>const a = 1</code></td></tr><tr><td><span class="line-number">2</span></td><td><code>const b = 2</code></td></tr></table>').text
    expect(code).toContain('```\nconst a = 1\nconst b = 2\n```')
  })
  it('preserves code carried by line-number attributes instead of deleting the whole line', () => {
    const text = htmlToMarkdown('<pre><code><span data-line-number="1">const x = 1;</span>\n<span data-line-number="2">const y = 2;</span></code></pre>').text
    expect(text).toContain('const x = 1;\nconst y = 2;')
  })
  it('keeps cell line breaks, inline formatting, links and mathematical annotations', () => {
    const text = htmlToMarkdown('<table><tr><th>项目</th></tr><tr><td>A<br>B <strong>重点</strong> <a href="https://example.test/source">来源</a> <span class="katex" data-tex="x^2"></span></td></tr></table>')
    expect(text.text).toContain('A<br>B **重点** [来源](https://example.test/source) $x^2$')
    expect(text.mathCount).toBe(1)
  })
  it('limits valid clipboard fragments without recovering math outside the selected range', () => {
    const html = '<h1>未选中</h1><span class="katex" data-tex="outside"></span><!--StartFragment--><p>实际选中</p><!--EndFragment--><p>未选中尾部</p>'
    expect(htmlToMarkdown(html).text).toBe('实际选中')
    expect(htmlToMarkdown('<!--EndFragment--><p>完整保留</p><!--StartFragment-->').text).toBe('完整保留')
    expect(htmlToMarkdown('<p data-note="<!--StartFragment-->">完整保留</p><p data-note="<!--EndFragment-->">尾部</p>').text).toBe('完整保留\n\n尾部')
  })
  it('coalesces equivalent bold nodes without producing visible Markdown stars', () => {
    expect(htmlToMarkdown('<p><strong>A</strong><strong>B</strong></p>').text).toBe('**AB**')
    expect(htmlToMarkdown('<p><strong><strong>重点</strong></strong></p>').text).toBe('**重点**')
    expect(htmlToMarkdown('<p><strong>A</strong> 正文 <strong>B</strong> <code>a ** b</code></p>').text).toBe('**A** 正文 **B** `a ** b`')
  })
  it('preserves quotes and ordering in recovered mathematical sources', () => {
    expect(htmlToMarkdown('<mjx-container data-tex="\\text{&quot;x&quot;}"></mjx-container>').text).toContain('\\text{"x"}')
    const scripts = htmlToMarkdown('<script type="math/tex">x</script><script type="math/tex; mode=display">y</script>').text
    expect(scripts.indexOf('$x$')).toBeLessThan(scripts.indexOf('$$\ny\n$$'))
  })
  it('keeps literal code characters even when copied spans carry mathematical metadata', () => {
    expect(htmlToMarkdown('<pre><code><span class="katex" data-tex="x^2">x²</span> **literal**</code></pre>').text).toBe('```\nx² **literal**\n```')
  })
  it('drops non-body script content while keeping plaintext fallback and script TeX', async () => {
    const source = { getData: (mime: string) => mime === 'text/plain' ? '必须保留的文字' : '<script>ignored()</script><style>.x{color:red}</style><iframe>伪正文</iframe>' }
    expect(richClipboardResult(source).text).toBe('必须保留的文字')
    expect((await richClipboardResultAsync(source)).text).toBe('必须保留的文字')
    const result = htmlToMarkdown('<script type="math/tex; mode=display">\\frac{1}{2}</script>')
    expect(result.text).toContain('$$\n\\frac{1}{2}\n$$')
    expect(result.mathCount).toBe(1)
  })
})
