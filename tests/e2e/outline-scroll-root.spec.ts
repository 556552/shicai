import { build } from 'esbuild'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from '@playwright/test'

let server: Server
let origin = ''

test.beforeAll(async () => {
  // 真实目录窗口配合可变滚动祖先，不依赖业务数据或全应用构建。
  const built = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { WindowedOutlineRows } from './src/ui/WindowedOutlineRows'
      const items = Array.from({ length: 2000 }, (_, index) => ({ key: 'row-' + index }))
      createRoot(document.getElementById('root')).render(
        <div id="outer" style={{ height: 600, width: 360, overflow: 'auto' }}>
          <div id="inner" style={{ height: 240, overflow: 'auto' }}>
            <WindowedOutlineRows items={items} className="outline" chunkSize={10} threshold={20}
              renderRow={(item) => <div key={item.key} data-row={item.key} style={{ height: 32 }}>{item.key}</div>} />
          </div>
        </div>)
    ` },
    bundle: true, jsx: 'automatic', format: 'iife', write: false,
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  })
  server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end('<style>body{margin:0}.outline{display:grid;gap:2px;align-content:start}</style><div id="root"></div><script>' + built.outputFiles[0].text + '</script>')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  if (server) await new Promise<void>(resolve => { server.close(resolve); server.closeAllConnections() })
})

async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  }))
}

test('moving scroll ownership to an ancestor keeps the complete outline windowed', async ({ page }) => {
  await page.goto(origin)
  await expect(page.locator('[data-row="row-0"]')).toBeVisible()
  await settle(page)
  await page.locator('#inner').evaluate(element => {
    element.style.height = 'auto'
    element.style.overflow = 'visible'
  })
  await settle(page)
  await expect.poll(() => page.locator('[data-row]').count()).toBeLessThan(200)
  await page.locator('#outer').evaluate(element => { element.scrollTop = element.scrollHeight })
  await expect(page.locator('[data-row="row-1999"]')).toBeInViewport()
  await expect.poll(() => page.locator('[data-row]').count()).toBeLessThan(200)
})

test('growing the scroll viewport refreshes its next-screen prefetch before a page scroll', async ({ page }) => {
  await page.goto(origin)
  await expect(page.locator('[data-row="row-0"]')).toBeVisible()
  await settle(page)
  await page.locator('#inner').evaluate(element => { element.style.height = '640px' })
  await settle(page)
  // 目标原本在旧预取范围之外；容器变高后应提前挂载，整屏滚动不会先露出空占位。
  await expect(page.locator('[data-row="row-35"]')).toHaveCount(1)
  expect(await page.locator('#inner').evaluate(element => {
    element.scrollTop = 640
    return Boolean(element.querySelector('[data-row="row-35"]'))
  })).toBe(true)
  await expect.poll(() => page.locator('[data-row]').count()).toBeLessThan(200)
})