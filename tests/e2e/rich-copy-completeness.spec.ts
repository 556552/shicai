import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/__rich_copy__', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><main id="source"></main></body></html>' }))
  await page.goto('/__rich_copy__')
})

test('rich copy preserves paragraph, list and table boundaries without changing code whitespace', async ({ page }) => {
  const text = await page.evaluate(async () => {
    const path = '/src/richCopy.ts'
    const { richPlainFromElement } = await import(/* @vite-ignore */ path) as typeof import('../../src/richCopy')
    const source = document.getElementById('source')!
    source.innerHTML = '<h2>标题</h2><p>第一段 <strong>重点</strong><br>换行</p><p>第二段</p><ul><li>项目甲</li><li>项目乙</li></ul><table><tr><th>列一</th><th>列二</th></tr><tr><td>A</td><td>B</td></tr></table><pre><code>  first\n\n\n  last</code></pre>'
    return richPlainFromElement(source)
  })
  expect(text).toContain('标题\n')
  expect(text).toContain('第一段 重点\n换行\n')
  expect(text).toContain('第二段\n')
  expect(text).toContain('项目甲\n')
  expect(text).toContain('列一\t列二\nA\tB')
  expect(text).toContain('  first\n\n\n  last')
})

test('rich copy uses complete collapsed code once and portable math without duplicate rendering layers', async ({ page }) => {
  const copied = await page.evaluate(async () => {
    const path = '/src/richCopy.ts'
    const { richHtmlFromElement, richPlainFromElement } = await import(/* @vite-ignore */ path) as typeof import('../../src/richCopy')
    const source = document.getElementById('source')!
    const lines = Array.from({ length: 30 }, (_, index) => `line_${index + 1}()`)
    source.innerHTML = `<figure class="display-code-block is-collapsed"><figcaption class="display-code-header">复制代码</figcaption><div class="display-code-body"><ol class="display-code-lines"><li>1</li></ol><pre><code>${lines.slice(0, 14).join('\n')}</code></pre></div><pre class="display-code-print display-code-plain" hidden><code>${lines.join('\n')}</code></pre><button class="display-code-expand">展开全部</button></figure><span class="katex-display"><span class="katex"><span class="katex-mathml"><math display="block"><semantics><mrow><msup><mi>x</mi><mn>2</mn></msup></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">重复视觉公式</span></span></span>`
    const clipboardPath = '/src/richClipboard.ts'
    const { htmlToMarkdown } = await import(/* @vite-ignore */ clipboardPath) as typeof import('../../src/richClipboard')
    const html = richHtmlFromElement(source)
    return { text: richPlainFromElement(source), html, roundTrip: htmlToMarkdown(html).text, originalHidden: source.querySelector('.display-code-print')?.hasAttribute('hidden') }
  })
  expect(copied.text.match(/line_1\(\)/g)).toHaveLength(1)
  expect(copied.text).toContain('line_30()')
  expect(copied.text).toContain('x^2')
  expect(copied.text).not.toMatch(/复制代码|展开全部|重复视觉公式/)
  expect(copied.html.match(/line_1\(\)/g)).toHaveLength(1)
  expect(copied.html).toContain('line_30()')
  expect(copied.html).not.toMatch(/hidden|katex-html|display-code-print/)
  expect(copied.html).toContain('<math display="block">')
  expect(copied.roundTrip.match(/line_1\(\)/g)).toHaveLength(1)
  expect(copied.roundTrip).toContain('line_30()')
  expect(copied.roundTrip).toContain('$$\nx^2\n$$')
  expect(copied.originalHidden).toBe(true)
})

test('copy while long Markdown is still rendering retains the complete source as plaintext', async ({ page }) => {
  const copied = await page.evaluate(async () => {
    const path = '/src/richCopy.ts'
    const { copyRenderedElement } = await import(/* @vite-ignore */ path) as typeof import('../../src/richCopy')
    const source = document.getElementById('source')!
    source.innerHTML = '<p>已排版开头</p><p class="display-markdown-pending">正在排版后续内容</p>'
    let text = ''
    let richWrites = 0
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { text = value }, write: async () => { richWrites += 1 } } })
    const rich = await copyRenderedElement(source, '# 已排版开头\n\n尚未挂载的完整尾部')
    return { text, rich, richWrites }
  })
  expect(copied.text).toContain('尚未挂载的完整尾部')
  expect(copied.text).not.toContain('正在排版')
  expect(copied.rich).toBe(false)
  expect(copied.richWrites).toBe(0)
})