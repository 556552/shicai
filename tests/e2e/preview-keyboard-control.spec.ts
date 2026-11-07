import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { createPreviewControlService } from '../../server/runtime/preview-control.mjs'
import { sendJson } from '../../server/runtime/http.mjs'

let server: Server
let service: ReturnType<typeof createPreviewControlService>
let origin = ''

test.beforeAll(async () => {
  // 真实组件、浏览器 fetch/SSE 与服务端直连；隔离数据库和主应用启动，不跑完整构建。
  const result = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import React, { useRef, useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { PreviewKeyboardControl } from './src/modules/PreviewKeyboardControl'
      import { useResultFullscreenMarking } from './src/modules/resultFullscreenMarking'
      function Preview() {
        const { store, renderMarker } = useResultFullscreenMarking(3, 'browser-integration')
        const [open, setOpen] = useState(true)
        const alignmentRef = useRef(null)
        return <section className="result-fullscreen" role="dialog" aria-label="结果预览">
          <header ref={alignmentRef}><PreviewKeyboardControl store={store} count={3} previewId="browser-integration" visibleLimit={3} onLoadMore={() => {}} open={open} onOpenChange={setOpen} alignmentRef={alignmentRef} /></header>
          {[0, 1, 2].map(index => <article key={index} data-result-mark-index={index}>结果 {index + 1} {renderMarker(index)}</article>)}
        </section>
      }
      function Fixture() {
        const [visible, setVisible] = useState(true)
        return <><button className="fixture-toggle" onClick={() => setVisible(!visible)}>{visible ? '关闭预览' : '打开预览'}</button>{visible && <Preview />}</>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    ` },
    bundle: true, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    loader: { '.css': 'empty', '.svg': 'dataurl', '.tsv': 'text' }, write: false, minify: true, logLevel: 'silent',
  })
  const fixture = result.outputFiles[0].text
  const styles = (await Promise.all(['src/index.css', 'src/styles/apple-tokens.css', 'src/styles/apple-primitives.css', 'src/styles/apple-results.css', 'src/styles/apple-effects.css', 'src/styles/apple-preview-keyboard.css', 'src/styles/apple-result-marking.css'].map(path => readFile(path, 'utf8')))).join('\n')
  service = createPreviewControlService()
  server = createServer((request, response) => {
    const url = new URL(request.url || '/', 'http://localhost')
    if (url.pathname === '/fixture.css') { response.setHeader('content-type', 'text/css'); response.end(styles); return }
    if (url.pathname === '/fixture.js') { response.setHeader('content-type', 'text/javascript'); response.end(fixture); return }
    if (url.pathname === '/host') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<input aria-label="外部输入"><iframe name="preview" src="/" style="width:100%;height:650px;border:0"></iframe>'); return }
    if (url.pathname === '/other') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<input aria-label="右屏输入" autofocus>'); return }
    if (url.pathname === '/') {
      response.setHeader('content-type', 'text/html; charset=utf-8')
      response.end('<link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui;padding:20px}header{height:50px}button{padding:8px}.native-popover{margin:0;max-width:440px;overflow:auto}article{margin:16px}.fixture-toggle{position:fixed;right:16px;top:16px;z-index:2147483647}</style><div id="root"></div><script src="/fixture.js"></script>')
      return
    }
    if (url.pathname === '/api/keyboard-helper/release') { sendJson(response, 200, { available: false, reason: '测试环境无需安装包' }); return }
    void service.serve(request, response, url, (_request, _response, scope) => {
      expect(scope).toBe('load_app_data')
      return true
    }).then((handled: boolean) => { if (!handled) sendJson(response, 404, { error: 'not found' }) })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  service?.close()
  if (server) await new Promise<void>((resolve) => { server.close(resolve); server.closeAllConnections() })
})

test('native commands advance the unfocused preview, undo and revoke when closed', async ({ page, context, request }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(`${origin}/host`)
  const preview = page.frameLocator('iframe[name="preview"]')
  const createdResponse = page.waitForResponse((response) => response.url().endsWith('/api/preview-control/create'))
  await preview.getByRole('button', { name: '连接键盘助手', exact: true }).click()
  const session = await (await createdResponse).json() as { sessionId: string; pairingCode: string }
  await expect(preview.getByRole('button', { name: '下载配对文件', exact: true })).toBeVisible()
  expect(await page.frame({ name: 'preview' })!.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches)).toBe(true)
  const contrast = await preview.locator('.native-popover').evaluate((popover) => {
    const luminance = (color: string) => {
      const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4 })
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
    }
    const foreground = luminance(getComputedStyle(popover.querySelector('.preview-keyboard-panel')!).color)
    const background = luminance(getComputedStyle(popover).backgroundColor)
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
  })
  expect(contrast).toBeGreaterThan(4.5)
  if (process.env.PREVIEW_CONTROL_SCREENSHOT) await preview.locator('.native-popover').screenshot({ path: process.env.PREVIEW_CONTROL_SCREENSHOT })
  const paired = await request.post(`${origin}/api/preview-control/pair`, { data: session })
  expect(paired.status()).toBe(200)
  const { deviceToken } = await paired.json() as { deviceToken: string }
  const device = { sessionId: session.sessionId, deviceToken }
  const command = async (action: string, commandId: string) => {
    const response = await request.post(`${origin}/api/preview-control/command`, { data: { ...device, action, commandId } })
    return { status: response.status(), body: await response.json() }
  }
  expect((await command('next', 'paused')).body.code).toBe('CONTROL_PAUSED')
  await expect(preview.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'false')
  expect((await command('resume', 'resume')).body.ok).toBe(true)
  expect((await command('next', 'next-first')).body.status.markedCount).toBe(1)
  await expect(preview.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'true')
  expect((await command('undo', 'undo')).body.status.markedCount).toBe(0)
  await expect(preview.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'false')

  // Playwright 模拟顶层页签始终聚焦；独立预览文档可验证失焦后仍接受 SSE。
  await page.getByRole('textbox', { name: '外部输入' }).fill('移开预览焦点')
  const other = await context.newPage()
  await other.goto(`${origin}/other`)
  await other.bringToFront()
  await other.getByRole('textbox', { name: '右屏输入' }).fill('继续在右屏工作')
  expect(await page.frame({ name: 'preview' })!.evaluate(() => document.hasFocus())).toBe(false)
  expect((await command('next', 'background-next')).body.status.markedCount).toBe(1)
  await expect(preview.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'true')
  await expect(other.getByRole('textbox', { name: '右屏输入' })).toBeFocused()
  expect((await command('next', 'background-next')).body.status.markedCount).toBe(1)
  await expect(preview.locator('.result-mark-toggle').nth(1)).toHaveAttribute('aria-pressed', 'false')

  await page.bringToFront()
  await preview.getByRole('button', { name: '关闭预览', exact: true }).click()
  await expect.poll(async () => (await request.post(`${origin}/api/preview-control/status`, { data: device })).status()).toBe(404)
  expect((await command('next', 'closed')).status).toBe(404)
  await preview.getByRole('button', { name: '打开预览', exact: true }).click()
  await expect(preview.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'false')
  expect(errors).toEqual([])
})