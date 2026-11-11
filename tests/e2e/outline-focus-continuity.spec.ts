import { build } from 'esbuild'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from '@playwright/test'

let server: Server
let origin = ''
type ProbeWindow = Window & { outlineProbe: { beginEdit: () => void; prepend: () => void; removeFirst: () => void; keys: () => string[] } }
const boundaryRow = (page: Page) => page.locator('[data-category-key="row:39"]')
const boundaryIndex = (page: Page) => page.evaluate(() => (window as ProbeWindow).outlineProbe.keys().indexOf('row:39'))

test.beforeAll(async () => {
  // 只打包真实目录及生产样式，240行足以跨越窗口边界，无需启动整个应用。
  const built = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { flushSync } from 'react-dom'
      import { CategoryOutline } from './src/ui/CategoryOutline'
      import './src/index.css'
      import './src/styles/apple-system.css'
      import './src/styles/apple-category-outline.css'
      const initial = Array.from({ length: 240 }, (_, index) => 'row:' + index)
      function Fixture() {
        const [keys, setKeys] = useState(initial)
        const [editing, setEditing] = useState(false)
        const [value, setValue] = useState('边界编辑名称 abcdef')
        const [selected, setSelected] = useState(null)
        const reorder = (source, target, position) => setKeys(current => {
          const next = current.filter(key => key !== source)
          next.splice(next.indexOf(target) + (position === 'after' ? 1 : 0), 0, source)
          return next
        })
        window.outlineProbe = {
          beginEdit: () => flushSync(() => setEditing(true)),
          prepend: () => flushSync(() => setKeys(current => ['new-row', ...current])),
          removeFirst: () => flushSync(() => setKeys(current => current.slice(1))),
          keys: () => keys,
        }
        return <main style={{ padding: 24 }}><div style={{ width: 420, height: 480, overflow: 'auto' }}>
          <CategoryOutline ariaLabel="目录边界" treeOnly
            nodes={keys.map(key => ({ key, parentKey: null, depth: 0, label: key, expanded: false, hasChildren: false,
              content: editing && key === 'row:39'
                ? <input aria-label="编辑边界分类" value={value} onChange={event => setValue(event.target.value)} /> : undefined,
            }))}
            selectedKey={selected} onSelect={setSelected} onToggle={() => {}} onReorder={reorder} />
        </div></main>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    ` },
    bundle: true, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.svg': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
    outdir: 'outline-focus-fixture', write: false, minify: true, logLevel: 'silent',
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

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(origin)
  await expect(boundaryRow(page)).toBeAttached()
})

test('keyboard reordering keeps the moved row focused across a window boundary in both directions', async ({ page }) => {
  const row = boundaryRow(page)
  await row.focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect.poll(() => boundaryIndex(page)).toBe(40)
  await expect(row).toBeFocused()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => boundaryIndex(page)).toBe(39)
  await expect(row).toBeFocused()
})

test('refreshing preceding rows preserves the editor value, focus and selection', async ({ page }) => {
  await page.evaluate(() => (window as ProbeWindow).outlineProbe.beginEdit())
  const input = page.getByRole('textbox', { name: '编辑边界分类' })
  await input.fill('保留输入内容 abcdef')
  await input.evaluate((element: HTMLInputElement) => { element.focus(); element.setSelectionRange(2, 5) })
  // 模拟后台刷新，不能用点击刷新按钮代替，以免测试本身先移走编辑焦点。
  for (const change of ['prepend', 'removeFirst'] as const) {
    await page.evaluate(action => (window as ProbeWindow).outlineProbe[action](), change)
    await expect(input).toHaveValue('保留输入内容 abcdef')
    await expect(input).toBeFocused()
    expect(await input.evaluate((element: HTMLInputElement) => [element.selectionStart, element.selectionEnd])).toEqual([2, 5])
  }
})

test('dropping a row across a window boundary preserves its focused drag handle', async ({ page }) => {
  const source = boundaryRow(page)
  await source.hover()
  const handle = source.getByRole('button', { name: '拖动排序 row:39', exact: true })
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12)
  const target = page.locator('[data-category-key="row:40"]')
  await target.scrollIntoViewIfNeeded()
  await expect(handle).toBeFocused()
  const to = (await target.boundingBox())!
  await page.mouse.move(to.x + 70, to.y + to.height - 3)
  await page.mouse.up()
  await expect.poll(() => boundaryIndex(page)).toBe(40)
  await expect(handle).toBeFocused()
})