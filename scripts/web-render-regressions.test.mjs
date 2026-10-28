/* global window, document */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'

// 仅编译受测组件到临时目录，无需启动后端或执行全站构建。
// WEB_RENDER_SOURCE_ROOT 可指向旧快照，验证回归断言确实能检出旧行为。
const sourceRoot = resolve(process.env.WEB_RENDER_SOURCE_ROOT || '.')
let browser
let directory
let bundle
before(async () => {
  directory = await mkdtemp(resolve(tmpdir(), 'shicai-render-tests-'))
  bundle = resolve(directory, 'components.js')
  await build({
    stdin: {
      resolveDir: sourceRoot,
      loader: 'tsx',
      contents: `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {flushSync} from 'react-dom';
        import {MarkdownDisplay} from './src/MarkdownDisplay';
        import {CodeBlock} from './src/CodeBlock';
        import {useGlobalSearch} from './src/modules/useGlobalSearch';
        const root = createRoot(document.getElementById('root'));
        window.renderMarkdown = source => flushSync(() => root.render(<MarkdownDisplay source={source} />));
        window.renderCode = (source, language) => {
          flushSync(() => root.render(null));
          const start = performance.now();
          flushSync(() => root.render(<div className="display-markdown"><CodeBlock source={source} language={language} highlightCode={false} showLineNumbers showCodeHeader maxHighlightChars={20000} /></div>));
          return performance.now() - start;
        };
        Object.defineProperty(navigator, 'clipboard', {value: {writeText: async text => {window.copiedText = text}}});
        window.calls = [];
        const backend = {
          globalSearch: (query, limit, mode, options) => new Promise(resolve => window.calls.push({query, signal: options?.signal, resolve})),
          loadSearchIndexStatus: async () => ({status: 'ready', pendingCount: 0, counts: {embeddings: 0}}),
        };
        function Search({enabled}) {
          const search = useGlobalSearch(backend, enabled, error => {window.searchError = String(error)});
          window.setQuery = query => flushSync(() => search.setQuery(query));
          return <div id="search-result">{search.result?.query}</div>;
        }
        window.renderSearch = enabled => flushSync(() => root.render(<Search enabled={enabled} />));
      `,
    },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    outfile: bundle,
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    loader: { '.css': 'empty' },
    // 这些测试不开图表/高亮等异步入口，保持定向编译成本与范围。
    plugins: [{ name: 'lazy-imports', setup(bundler) {
      bundler.onResolve({ filter: /.*/ }, (args) => args.kind === 'dynamic-import' ? { path: args.path, external: true } : undefined)
    } }],
    logLevel: 'silent',
  })
  browser = await chromium.launch({ headless: true })
})
after(async () => {
  await browser?.close()
  if (directory) await rm(directory, { recursive: true, force: true })
})

async function withPage(run) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="root"></div>')
    await page.addStyleTag({ content: (await Promise.all(['apple-tokens.css', 'apple-primitives.css', 'apple-markdown.css', 'apple-results.css', 'apple-print.css'].map((name) => readFile(resolve(sourceRoot, 'src/styles', name), 'utf8')))).join('\n') })
    await page.addScriptTag({ path: bundle })
    await run(page)
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

for (const idleSupported of [true, false]) {
  test(`Markdown finishes every segment with idle callbacks ${idleSupported ? 'enabled' : 'disabled'}`, () => withPage(async (page) => {
    if (!idleSupported) await page.evaluate(() => { window.requestIdleCallback = undefined })
    const source = Array.from({ length: 24 }, (_, index) => `paragraph ${index} ${'word '.repeat(3200)}\n\n`).join('')
    await page.evaluate((text) => window.renderMarkdown(text), source)
    await page.waitForFunction(() => !document.querySelector('.display-markdown-pending') && document.querySelector('#root')?.textContent.includes('paragraph 23'), null, { timeout: 2500 })
    assert.match(await page.locator('#root').textContent(), /paragraph 23/)
    // 切换正文后旧任务不得继续追加；新正文也必须从头排完。
    await page.evaluate((text) => window.renderMarkdown(text), source.replaceAll('paragraph', 'replacement'))
    await page.waitForFunction(() => !document.querySelector('.display-markdown-pending') && document.querySelector('#root')?.textContent.includes('replacement 23'), null, { timeout: 2500 })
    assert.match(await page.locator('#root').textContent(), /replacement 23/)
    assert.doesNotMatch(await page.locator('#root').textContent(), /paragraph/)
  }))
}

test('large code has bounded markup while expand, wrap and copy retain the entire source', () => withPage(async (page) => {
  const source = Array.from({ length: 25000 }, (_, index) => `${index % 2 ? '-' : '+'}line ${index}`).join('\n')
  const milliseconds = await page.evaluate((text) => window.renderCode(text, 'diff'), source)
  const foldedNodes = await page.locator('#root *').count()
  console.log(JSON.stringify({ codeLines: 25000, foldedNodes, mountMs: milliseconds }))
  assert.ok(foldedNodes < 200, `${foldedNodes} nodes in folded code`)
  assert.equal(await page.locator('.display-code-lines li').count(), 14)
  assert.equal(await page.locator('.display-code-print code').textContent(), source)
  assert.equal(await page.locator('.display-code-print').isVisible(), false)
  await page.evaluate(() => { const pre = document.createElement('pre'); pre.id = 'hidden-source'; pre.hidden = true; pre.textContent = 'hidden Mermaid source'; document.querySelector('.display-markdown').append(pre) })
  await page.emulateMedia({ media: 'print' })
  assert.equal(await page.locator('#hidden-source').isVisible(), false)
  assert.equal(await page.locator('.display-code-print').isVisible(), true)
  assert.equal(await page.locator('.display-code-print').evaluate((node) => window.getComputedStyle(node).whiteSpace), 'pre-wrap')
  assert.equal(await page.locator('.display-code-body').isVisible(), false)
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: '复制代码', exact: true }).click()
  await page.waitForFunction(() => typeof window.copiedText === 'string', null, { timeout: 1500 })
  assert.ok(await page.evaluate((text) => window.copiedText === text, source), 'copy retains full source')
  await page.getByRole('button', { name: /展开全部/ }).click()
  assert.ok(await page.locator('.display-code-body .display-code-plain code').evaluate((node, text) => node.textContent === text, source), 'expanded code retains full source')
  assert.ok(await page.locator('#root *').count() < 200)
  assert.equal((await page.locator('.display-code-lines').textContent()).split('\n').length, 25000)
  await page.getByRole('button', { name: '自动换行', exact: true }).click()
  assert.ok(await page.locator('.display-code-body .display-code-plain code').evaluate((node, text) => node.textContent === text, source), 'expanded code retains full source')
  assert.equal(await page.locator('.display-code-lines').count(), 0)
  await page.getByRole('button', { name: '收起代码' }).click()
  assert.doesNotMatch(await page.locator('.display-code-body .display-code-plain code').textContent(), /line 24999/)
}))

test('search cancels superseded and closed requests and ignores their late results', () => withPage(async (page) => {
  await page.evaluate(() => window.renderSearch(true))
  for (let index = 0; index < 3; index += 1) {
    await page.evaluate((value) => window.setQuery(value), `query${index}`)
    await page.waitForFunction((count) => window.calls.length === count, index + 1)
  }
  assert.deepEqual(await page.evaluate(() => window.calls.map((call) => call.signal?.aborted)), [true, true, false])
  await page.evaluate(() => {
    window.calls[2].resolve({ query: 'current' })
    window.calls[0].resolve({ query: 'stale' })
  })
  await page.waitForFunction(() => document.querySelector('#search-result')?.textContent === 'current')
  await page.evaluate(() => window.renderSearch(false))
  assert.deepEqual(await page.evaluate(() => window.calls.map((call) => call.signal?.aborted)), [true, true, true])
}))