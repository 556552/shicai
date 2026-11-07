import { build } from 'esbuild'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'

let server: Server
let origin = ''
type ProbeWindow = Window & { previewPerformance: { advance: (count: number) => void; unmount: () => void; loadCount: () => number }; scrollTargets: number[] }

test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, '桌面 Chromium 验证预览连续推进')

test.beforeAll(async () => {
  const built = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import React, { useCallback, useRef, useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { flushSync } from 'react-dom'
      import { PreviewExtensionControl } from './src/modules/PreviewExtensionControl'
      import { createResultMarkStore } from './src/modules/resultFullscreenMarking'
      import { ResultMarkToggle } from './src/modules/ResultMarkToggle'
      const store = createResultMarkStore()
      let loadCount = 0
      function Fixture() {
        const [limit, setLimit] = useState(40)
        const alignmentRef = useRef(null)
        const loadMore = useCallback(() => { loadCount += 1; setLimit(value => Math.min(80, value + 40)) }, [])
        return <><input aria-label="正在编辑的内容" /><section className="result-fullscreen" ref={alignmentRef}>
          <PreviewExtensionControl store={store} count={80} visibleLimit={limit} onLoadMore={loadMore}
            open={false} onOpenChange={() => {}} alignmentRef={alignmentRef} />
          <div style={{ height: 200, overflow: 'auto' }}>{Array.from({ length: limit }, (_, index) =>
            <article key={index} data-result-mark-index={index} style={{ height: 32 }}>结果 {index + 1}<ResultMarkToggle index={index} store={store} /></article>)}</div>
        </section></>
      }
      const root = createRoot(document.getElementById('root'))
      root.render(<Fixture />)
      window.previewPerformance = {
        advance(count) { for (let index = 0; index < count; index += 1) flushSync(() => store.markNext(80)) },
        unmount() { flushSync(() => root.unmount()) },
        loadCount() { return loadCount },
      }
    ` },
    bundle: true, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    loader: { '.css': 'empty', '.svg': 'dataurl', '.tsv': 'text' }, write: false, minify: true, logLevel: 'silent',
  })
  const script = built.outputFiles[0].text
  server = createServer((request, response) => {
    if (request.url === '/fixture.js') { response.setHeader('content-type', 'text/javascript'); response.end(script); return }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end('<div id="root"></div><script src="/fixture.js"></script>')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(async () => {
  if (server) await new Promise<void>(resolve => { server.close(resolve); server.closeAllConnections() })
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const probe = window as ProbeWindow
    probe.scrollTargets = []
    const scroll = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (options) {
      if (this.hasAttribute('data-result-mark-index')) probe.scrollTargets.push(Number(this.getAttribute('data-result-mark-index')))
      scroll.call(this, options)
    }
  })
  await page.goto(origin)
  await expect(page.getByRole('button', { name: '浏览器扩展：未连接' })).toBeVisible()
})

// 同一任务内强制独立提交，测量每帧合并；不是操作系统快捷键延迟基准。
test('continuous marks keep all results while scrolling only to the latest item in a frame', async ({ page }) => {
  await page.getByRole('textbox').fill('仍在其他内容中输入')
  await page.evaluate(() => (window as ProbeWindow).previewPerformance.advance(40))
  await expect(page.locator('.result-mark-toggle[aria-pressed="true"]')).toHaveCount(40)
  await expect.poll(() => page.evaluate(() => (window as ProbeWindow).scrollTargets)).toEqual([39])
  await expect(page.getByRole('textbox')).toBeFocused()
})

test('closing the preview cancels pending scroll work', async ({ page }) => {
  await page.evaluate(() => {
    const probe = window as ProbeWindow
    probe.previewPerformance.advance(40)
    probe.previewPerformance.unmount()
  })
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  expect(await page.evaluate(() => (window as ProbeWindow).scrollTargets)).toEqual([])
})

test('continuous marks still load the next page before scrolling to its final result', async ({ page }) => {
  await page.evaluate(() => (window as ProbeWindow).previewPerformance.advance(60))
  await expect(page.locator('[data-result-mark-index]')).toHaveCount(80)
  await expect(page.locator('.result-mark-toggle[aria-pressed="true"]')).toHaveCount(60)
  await expect.poll(() => page.evaluate(() => (window as ProbeWindow).scrollTargets)).toEqual([59])
  expect(await page.evaluate(() => (window as ProbeWindow).previewPerformance.loadCount())).toBe(1)
})