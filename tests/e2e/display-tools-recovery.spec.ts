import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let fixtureScript = ''
test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { useDisplayAreaTools } from './src/modules/useDisplayAreaTools'
      function Fixture() {
        const [key, setKey] = useState('first')
        const [pending, setPending] = useState(true)
        const tools = useDisplayAreaTools({ contentKey: key, plainText: key === 'empty' ? '' : '# 标题\\n\\n完整尾部', exportName: '导出验证' })
        return <>
          <button id="copy" onClick={() => void tools.copyRich()}>{tools.richCopyLabel}</button>
          <button onClick={() => setKey('empty')}>清空正文</button>
          <button onClick={() => setKey('second')}>切换正文</button>
          <button onClick={() => setPending(false)}>完成排版</button>
          <button onClick={() => { try { tools.exportHtml() } catch {} }}>导出 HTML</button>
          <p role="status">{tools.htmlExportError}</p>
          <div ref={tools.setCopySource}>{key !== 'empty' ? <><h2>标题</h2>{pending ? <p className="display-markdown-pending">正在排版</p> : <p><strong>完整尾部</strong></p>}</> : null}</div>
        </>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic', loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' },
  })
  fixtureScript = result.outputFiles[0].text
})

test.beforeEach(async ({ page }) => {
  await page.route('**/__display_tools__', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><main id="root"></main></body></html>' }))
  await page.goto('/__display_tools__')
  await page.addScriptTag({ type: 'module', content: fixtureScript })
})

test('copy reports denied, unavailable and empty clipboard writes without stale success', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => undefined } }))
  await page.locator('#copy').click()
  await expect(page.locator('#copy')).toHaveText('已复制文本')
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new DOMException('denied', 'NotAllowedError') } } }))
  await page.locator('#copy').click()
  await expect(page.locator('#copy')).toHaveText('复制失败，请重试')
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }))
  await page.locator('#copy').click()
  await expect(page.locator('#copy')).toHaveText('复制失败，请重试')
  await page.getByRole('button', { name: '清空正文' }).click()
  await page.locator('#copy').click()
  await expect(page.locator('#copy')).toHaveText('没有可复制的内容')
})

test('late clipboard completion cannot replace feedback for a newer document and attempt', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise<void>((resolve) => { Object.assign(window, { finishOldCopy: resolve }) }) } }))
  await page.locator('#copy').click()
  await page.getByRole('button', { name: '切换正文' }).click()
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('failed') } } }))
  await page.locator('#copy').click()
  await expect(page.locator('#copy')).toHaveText('复制失败，请重试')
  await page.evaluate(() => (window as unknown as { finishOldCopy: () => void }).finishOldCopy())
  await expect(page.locator('#copy')).toHaveText('复制失败，请重试')
})

test('HTML export refuses partial rendering and exports all formatted content after completion', async ({ page }) => {
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await page.getByRole('button', { name: '导出 HTML' }).click()
  await expect(page.getByRole('status')).toContainText('正文仍在排版')
  expect(downloads).toEqual([])
  await page.getByRole('button', { name: '完成排版' }).click()
  const downloadReady = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 HTML' }).click()
  const download = await downloadReady
  const html = await readFile((await download.path())!, 'utf8')
  expect(html).toContain('<strong>完整尾部</strong>')
  expect(html).not.toContain('正在排版')
  await expect(page.getByRole('status')).toHaveText('')
})