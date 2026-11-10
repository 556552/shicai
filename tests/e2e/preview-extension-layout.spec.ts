import { build } from 'esbuild'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

let server: Server
let origin = ''

test.beforeAll(async () => {
  // 渲染生产组件和真实样式，独立服务避免依赖用户数据或全应用构建。
  const built = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import React, { useState, useRef } from 'react'
      import { createRoot } from 'react-dom/client'
      import { createPortal } from 'react-dom'
      import './src/index.css'
      import './src/styles/apple-system.css'
      import './src/styles/apple-effects.css'
      import { PreviewExtensionControl } from './src/modules/PreviewExtensionControl'
      import { BrowserExtensionDownload } from './src/modules/BrowserExtensionDownload'
      import { createResultMarkStore } from './src/modules/resultFullscreenMarking'
      import { NativeButton, NativeDialog } from './src/ui/native'
      const store = createResultMarkStore()
      function Fixture() {
        const [open, setOpen] = useState(false)
        const [install, setInstall] = useState(false)
        const alignmentRef = useRef(null)
        return <section className="result-fullscreen"><div className="result-fullscreen-panel">
          <header className="result-fullscreen-header">
            <div><span className="eyebrow">结果预览</span><strong>80 条</strong></div>
            <div ref={alignmentRef} className="button-row result-fullscreen-toolbar">
              <NativeButton onClick={() => setInstall(true)}>安装入口</NativeButton>
              <PreviewExtensionControl store={store} count={80} visibleLimit={40} onLoadMore={() => {}}
                open={open} onOpenChange={setOpen} alignmentRef={alignmentRef} />
            </div>
          </header><div style={{ padding: 24 }}>素材结果预览</div>
        </div>{install ? createPortal(<NativeDialog label="下载安装浏览器扩展" title="下载安装浏览器扩展" onClose={() => setInstall(false)}>
          <BrowserExtensionDownload showInstructions />
        </NativeDialog>, document.body) : null}</section>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    ` },
    bundle: true, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    loader: { '.svg': 'dataurl', '.tsv': 'text', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
    outdir: 'preview-extension-layout-fixture', write: false, minify: true, logLevel: 'silent',
  })
  const script = built.outputFiles.find(file => file.path.endsWith('.js'))!.text
  const css = built.outputFiles.find(file => file.path.endsWith('.css'))!.text
  server = createServer((request, response) => {
    if (request.url === '/fixture.js') { response.setHeader('content-type', 'text/javascript'); response.end(script); return }
    if (request.url === '/fixture.css') { response.setHeader('content-type', 'text/css'); response.end(css); return }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end('<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  if (server) await new Promise<void>(resolve => { server.close(resolve); server.closeAllConnections() })
})

for (const width of [1440, 390, 320]) for (const theme of ['light', 'dark'] as const) {
  test(`extension installation fits ${width}px in ${theme} and keeps keyboard access`, async ({ page, browserName }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.goto(origin)
    await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
    const trigger = page.getByRole('button', { name: '浏览器扩展：未连接' })
    await trigger.click()
    const panel = page.getByRole('group', { name: '浏览器扩展控制' })
    const summary = panel.locator('summary')
    await summary.focus()
    await page.keyboard.press('Enter')
    await expect(panel.locator('details')).toHaveAttribute('open', '')
    const metrics = await panel.evaluate(element => {
      const bounds = element.getBoundingClientRect()
      const small = element.querySelector('.browser-extension-install small')!
      const channels = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).map(Number)
      const luminance = (values: number[]) => values.map(value => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
      const foreground = luminance(channels(getComputedStyle(small).color))
      const background = luminance(channels(getComputedStyle(element).backgroundColor))
      return {
        width: element.clientWidth, scrollWidth: element.scrollWidth,
        left: bounds.left, right: bounds.right, bottom: bounds.bottom,
        contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
      }
    })
    await testInfo.attach('layout-metrics', { body: JSON.stringify(metrics), contentType: 'application/json' })
    expect.soft(metrics.scrollWidth, '安装说明与快捷键不能产生横向滚动').toBeLessThanOrEqual(metrics.width)
    expect.soft(metrics.left).toBeGreaterThanOrEqual(0)
    expect.soft(metrics.right).toBeLessThanOrEqual(width)
    expect.soft(metrics.bottom).toBeLessThanOrEqual(900)
    expect.soft(metrics.contrast, '沉浸背景中的安装说明保持可读').toBeGreaterThanOrEqual(4.5)
    // macOS Safari 默认 Tab 跳过按钮，Option-Tab 对应完整键盘导航。
    await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
    await expect(panel.getByRole('button', { name: '下载浏览器扩展' })).toBeFocused()
    // 说明长于窗口时仍能滚动到最后一段，横向位置不应改变。
    const lastInstruction = panel.locator('.browser-extension-install small').last()
    await lastInstruction.scrollIntoViewIfNeeded()
    await expect(lastInstruction).toBeInViewport()
    expect(await panel.evaluate(element => element.scrollLeft)).toBe(0)
    if (process.env.PREVIEW_EXTENSION_SCREENSHOT_DIR) {
      await mkdir(process.env.PREVIEW_EXTENSION_SCREENSHOT_DIR, { recursive: true })
      await panel.evaluate(element => { element.scrollTop = 0 })
      await page.screenshot({ path: join(process.env.PREVIEW_EXTENSION_SCREENSHOT_DIR, `panel-${browserName}-${width}-${theme}.png`) })
    }
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(trigger).toBeFocused()
    const installTrigger = page.getByRole('button', { name: '安装入口' })
    await installTrigger.click()
    const dialog = page.getByRole('dialog', { name: '下载安装浏览器扩展' })
    await expect(dialog).toBeVisible()
    expect(await dialog.locator('.native-dialog-body').evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
    await expect(dialog.getByRole('button', { name: '下载浏览器扩展' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(installTrigger).toBeFocused()
  })
}