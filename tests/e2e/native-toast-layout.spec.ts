import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { expect, test } from '@playwright/test'

let script = ''
let styles = ''

test.beforeAll(async () => {
  // 真实通知组件与层叠样式，验证长错误、技术详情和键盘滚动，不需要业务后端。
  const result = await build({
    stdin: { contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { SystemStatusNotice } from './src/modules/systemStatusNotice'
      function Fixture() {
        const [notice, setNotice] = useState('上传失败，请检查连接后重试。'.repeat(20) + '（请求 ID：round5-native-toast-layout-check）')
        return <><button onClick={() => setNotice('设置已保存')}>显示短通知</button><SystemStatusNotice notice={notice} statusOk statusMessage="已连接" autoDismissMs={0} onClose={() => setNotice('')} /></>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic', loader: { '.svg': 'dataurl', '.css': 'empty', '.tsv': 'text' }, define: { 'import.meta.env': '{}' },
  })
  script = result.outputFiles[0].text
  styles = (await Promise.all(['src/index.css', ...['tokens', 'controls', 'primitives', 'panels', 'typography', 'accessibility', 'mobile'].map(name => `src/styles/apple-${name}.css`)].map(path => readFile(path, 'utf8')))).join('\n')
})

for (const width of [1440, 320]) {
  test(`long notices keep a bounded body and a reachable close action at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.route('**/__notice_layout__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="root"></main></body></html>' }))
    await page.goto('/__notice_layout__')
    await page.addStyleTag({ content: styles })
    await page.addScriptTag({ type: 'module', content: script })
    await page.evaluate(() => document.documentElement.style.fontSize = '32px')
    const notice = page.locator('.system-status-notice')
    const content = notice.locator('.technical-notice-content')
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme)
      await expect(notice.getByRole('button', { name: '关闭', exact: true })).toBeInViewport()
      expect(await notice.evaluate(element => {
        const rect = element.getBoundingClientRect()
        return rect.height <= innerHeight / 2 && rect.left >= 0 && rect.right <= innerWidth
      })).toBe(true)
      await expect.poll(() => content.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
      await content.evaluate(element => element.scrollTop = 0)
      await content.focus()
      await page.keyboard.press('ArrowDown')
      await expect.poll(() => content.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
      await notice.getByText('技术详情', { exact: true }).click()
      const copy = notice.getByRole('button', { name: /复制请求 ID|已复制/ })
      await copy.scrollIntoViewIfNeeded()
      await copy.focus()
      await expect(copy).toBeInViewport()
      await copy.press('Enter')
      await expect(copy).toHaveText('已复制')
      expect(await content.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      await page.screenshot({ path: info.outputPath(`notice-${theme}.png`) })
      await notice.getByText('技术详情', { exact: true }).click()
    }
    await notice.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(notice).toBeHidden()
    await page.getByRole('button', { name: '显示短通知', exact: true }).click()
    await expect(notice).toContainText('设置已保存')
    await expect(notice.getByRole('button', { name: '关闭', exact: true })).toBeInViewport()
  })
}