import { build } from 'esbuild'
import { createServer, type Server } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { chromium, expect, test, type Worker } from '@playwright/test'
import { packagePreviewExtension } from '../../server/runtime/preview-extension-package.mjs'

type Reply = { ok: boolean; error?: string; target: null | { tabId: number; state: { paused: boolean; markedCount: number } } }
let server: Server
let origin = ''
let extensionDirectory = ''

test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'MV3 扩展仅验证桌面 Chromium')

test.beforeAll(async () => {
  const built = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import React, { useState } from 'react'
      import { createRoot } from 'react-dom/client'
      import { useResultFullscreenMarking } from './src/modules/resultFullscreenMarking'
      import { usePreviewExtensionControl } from './src/modules/usePreviewExtensionControl'
      function Preview() {
        const { store, renderMarker } = useResultFullscreenMarking(3, 'extension-integration')
        const { state, disconnect } = usePreviewExtensionControl({ store, count: 3 })
        return <section role="dialog" className="result-fullscreen" aria-label="结果预览">
          <p data-testid="preview-status">{JSON.stringify(state)}</p>
          <button onClick={disconnect}>网页断开</button>
          {[0, 1, 2].map(index => <article key={index}>结果 {index + 1} {renderMarker(index)}</article>)}
        </section>
      }
      function Fixture() {
        const [visible, setVisible] = useState(true)
        return <><button onClick={() => setVisible(!visible)}>{visible ? '关闭预览' : '打开预览'}</button>{visible && <Preview />}</>
      }
      createRoot(document.getElementById('root')).render(<Fixture />)
    ` },
    bundle: true, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    loader: { '.css': 'empty', '.svg': 'dataurl', '.tsv': 'text' }, write: false, minify: true, logLevel: 'silent',
  })
  const script = built.outputFiles[0].text
  server = createServer((request, response) => {
    if (request.url === '/fixture.js') { response.setHeader('content-type', 'text/javascript'); response.end(script); return }
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(request.url === '/other' ? '<input aria-label="另一页面输入" autofocus>'
      : '<div id="root"></div><script src="/fixture.js"></script>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  extensionDirectory = await mkdtemp(path.join(os.tmpdir(), 'preview-extension-e2e-'))
  const { files } = await packagePreviewExtension()
  const manifest = JSON.parse(files['manifest.json'].toString())
  expect(manifest.permissions.sort()).toEqual(['activeTab', 'scripting', 'storage'])
  expect(manifest.host_permissions).toBeUndefined()
  expect(manifest.optional_host_permissions).toBeUndefined()
  await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(path.join(extensionDirectory, name), bytes as Uint8Array)))
  // 仅临时测试副本暴露模块句柄；发行源与 ZIP 不包含测试入口，也不增加站点权限。
  await writeFile(path.join(extensionDirectory, 'service-worker.js'), files['service-worker.js'].toString() + '\nglobalThis.__previewTestController = controller; globalThis.__PreviewController = PreviewController;')
})

test.afterAll(async () => {
  if (server) await new Promise<void>((resolve) => { server.close(resolve); server.closeAllConnections() })
  if (extensionDirectory) await rm(extensionDirectory, { recursive: true, force: true })
})

async function command(worker: Worker, action: string): Promise<Reply> {
  // 调用真实 worker 注册的同一控制器；不冒充操作系统全局快捷键测试。
  return worker.evaluate(`globalThis.__previewTestController.handle(${JSON.stringify(action)})`)
}

test('real MV3 extension controls the selected preview across tabs and revokes closed targets', async () => {
  const context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extensionDirectory}`, `--load-extension=${extensionDirectory}`, '--enable-unsafe-extension-debugging'] })
  try {
    const page = await context.newPage()
    await page.goto(origin)
    await expect(page.getByTestId('preview-status')).toBeVisible()
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
    const extensionId = new URL(worker.url()).host
    const browserSession = await context.browser()!.newBrowserCDPSession()
    const { targetInfos } = await browserSession.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] })
    const tabTarget = targetInfos.find(target => target.url === page.url())!
    await browserSession.send('Extensions.triggerAction', { id: extensionId, targetId: tabTarget.targetId })
    const connected = await command(worker, 'connect-current')
    expect(connected.ok).toBe(true)
    expect(connected.target?.state.paused).toBe(true)
    if (process.env.PREVIEW_EXTENSION_SCREENSHOT) {
      const { targetInfos: popupTargets } = await browserSession.send('Target.getTargets')
      const popup = popupTargets.find(target => target.url === `chrome-extension://${extensionId}/popup.html`)!
      const { sessionId } = await browserSession.send('Target.attachToTarget', { targetId: popup.targetId, flatten: false })
      const captured = new Promise<string>((resolve, reject) => {
        const receive = (event: { sessionId: string; message: string }) => {
          if (event.sessionId !== sessionId) return
          const result = JSON.parse(event.message)
          if (result.id !== 1) return
          browserSession.off('Target.receivedMessageFromTarget', receive)
          if (result.error) reject(new Error(result.error.message))
          else resolve(result.result.data)
        }
        browserSession.on('Target.receivedMessageFromTarget', receive)
      })
      await browserSession.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'png' } }) })
      await writeFile(process.env.PREVIEW_EXTENSION_SCREENSHOT, Buffer.from(await captured, 'base64'))
      await browserSession.send('Target.detachFromTarget', { sessionId })
    }
    expect((await command(worker, 'next')).error).toBe('paused')
    expect((await command(worker, 'resume')).ok).toBe(true)
    expect((await command(worker, 'next')).target?.state.markedCount).toBe(1)
    await expect(page.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'true')
    expect((await command(worker, 'undo')).target?.state.markedCount).toBe(0)

    const other = await context.newPage()
    await other.goto(`${origin}/other`)
    await other.bringToFront()
    await other.getByRole('textbox', { name: '另一页面输入' }).fill('继续在另一页面工作')
    const active = await worker.evaluate(`chrome.tabs.get(${connected.target!.tabId}).then(tab => tab.active)`)
    expect(active).toBe(false)
    expect((await command(worker, 'next')).target?.state.markedCount).toBe(1)
    await expect(page.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'true')
    await expect(other.getByRole('textbox', { name: '另一页面输入' })).toBeFocused()
    expect((await command(worker, 'pause')).target?.state.paused).toBe(true)
    expect((await command(worker, 'next')).error).toBe('paused')
    await expect(page.locator('.result-mark-toggle').nth(1)).toHaveAttribute('aria-pressed', 'false')

    // 强制暂停/唤醒真实 MV3 worker，session 只恢复绑定与状态，不能重放按键。
    const workerSession = await context.newCDPSession(page)
    const versions = new Map<string, { versionId: string; scriptURL: string; runningStatus: string }>()
    workerSession.on('ServiceWorker.workerVersionUpdated', ({ versions: changes }) => {
      for (const version of changes) versions.set(version.versionId, version)
    })
    await workerSession.send('ServiceWorker.enable')
    await expect.poll(() => [...versions.values()].find(version => version.scriptURL === worker.url())?.runningStatus).toBe('running')
    const version = [...versions.values()].find(version => version.scriptURL === worker.url())!
    await workerSession.send('ServiceWorker.stopWorker', { versionId: version.versionId })
    await expect.poll(() => versions.get(version.versionId)?.runningStatus).toBe('stopped')
    await workerSession.send('ServiceWorker.startWorker', { scopeURL: `chrome-extension://${extensionId}/` })
    await expect.poll(() => versions.get(version.versionId)?.runningStatus).toBe('running')
    const restored = await command(worker, 'get-state')
    expect(restored.target?.state.markedCount).toBe(1)
    expect(restored.target?.state.paused).toBe(true)
    await expect(page.locator('.result-mark-toggle').nth(1)).toHaveAttribute('aria-pressed', 'false')

    await page.bringToFront()
    await page.getByRole('button', { name: '关闭预览', exact: true }).click()
    await expect.poll(async () => (await command(worker, 'get-state')).target).toBeNull()
    expect((await command(worker, 'next')).error).toBe('not_connected')
    await page.getByRole('button', { name: '打开预览', exact: true }).click()
    expect((await command(worker, 'connect-current')).ok).toBe(true)
    await expect(page.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'false')
    await page.goto(`${origin}/other`)
    await expect.poll(async () => (await command(worker, 'get-state')).target).toBeNull()
    expect((await command(worker, 'next')).error).toBe('not_connected')
  } finally { await context.close() }
})