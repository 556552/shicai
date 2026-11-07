import { build } from 'esbuild'
import { createServer, type Server } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { chromium, expect, test, type CDPSession, type Worker } from '@playwright/test'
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

type PopupResult = { result?: { value?: unknown }; data?: string; exceptionDetails?: { text: string } }
let popupRequestId = 0

/** 真实扩展弹窗不出现在 Playwright pages 中，通过其 CDP target 验证按钮和运行时消息。 */
async function popupRequest(session: CDPSession, sessionId: string, method: string, params: Record<string, unknown>): Promise<PopupResult> {
  const id = ++popupRequestId
  let receive!: (event: { sessionId: string; message: string }) => void
  let timer: ReturnType<typeof setTimeout> | undefined
  const reply = new Promise<PopupResult>((resolve, reject) => {
    receive = (event) => {
      if (event.sessionId !== sessionId) return
      const packet = JSON.parse(event.message)
      if (packet.id !== id) return
      if (packet.error || packet.result?.exceptionDetails) reject(new Error(packet.error?.message || packet.result.exceptionDetails.text))
      else resolve(packet.result)
    }
    session.on('Target.receivedMessageFromTarget', receive)
    timer = setTimeout(() => reject(new Error(`Extension popup ${method} timed out`)), 5000)
    void session.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) }).catch(reject)
  })
  try { return await reply }
  finally { clearTimeout(timer); session.off('Target.receivedMessageFromTarget', receive) }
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
    let popupTargetId = ''
    await expect.poll(async () => {
      const { targetInfos: popupTargets } = await browserSession.send('Target.getTargets')
      popupTargetId = popupTargets.find(target => target.url === `chrome-extension://${extensionId}/popup.html`)?.targetId || ''
      return popupTargetId
    }).not.toBe('')
    const { sessionId } = await browserSession.send('Target.attachToTarget', { targetId: popupTargetId, flatten: false })
    try {
      await expect.poll(async () => (await popupRequest(browserSession, sessionId, 'Runtime.evaluate', {
        expression: 'document.querySelectorAll("#shortcut-list .shortcut-row").length === 3 && document.getElementById("connect").disabled === false', returnByValue: true,
      })).result?.value).toBe(true)
      const label = await popupRequest(browserSession, sessionId, 'Runtime.evaluate', {
        expression: 'document.getElementById("connect").textContent', returnByValue: true,
      })
      expect(label.result?.value).toBe('一键连接并启用')
      await popupRequest(browserSession, sessionId, 'Runtime.evaluate', { expression: 'document.getElementById("connect").click()' })
      // 只点击一次；必须等网页启用的回执再显示成功，不通过控制器补发 resume。
      await expect.poll(() => command(worker, 'get-state')).toMatchObject({ target: { state: { paused: false } } })
      await expect(page.getByTestId('preview-status')).toContainText('"connected":true,"paused":false')
      await expect.poll(async () => (await popupRequest(browserSession, sessionId, 'Runtime.evaluate', {
        expression: 'document.getElementById("status").textContent', returnByValue: true,
      })).result?.value).toBe('快捷键已启用')
      if (process.env.PREVIEW_EXTENSION_SCREENSHOT) {
        const screenshot = await popupRequest(browserSession, sessionId, 'Page.captureScreenshot', { format: 'png' })
        await writeFile(process.env.PREVIEW_EXTENSION_SCREENSHOT, Buffer.from(screenshot.data!, 'base64'))
      }
    } finally { await browserSession.send('Target.detachFromTarget', { sessionId }) }
    const connected = await command(worker, 'get-state')
    expect(connected.ok).toBe(true)
    expect(connected.target?.state.paused).toBe(false)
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
    const reconnected = await command(worker, 'connect-current')
    expect(reconnected.ok).toBe(true)
    expect(reconnected.target?.state.paused).toBe(false)
    await expect(page.locator('.result-mark-toggle').first()).toHaveAttribute('aria-pressed', 'false')
    await page.goto(`${origin}/other`)
    await expect.poll(async () => (await command(worker, 'get-state')).target).toBeNull()
    expect((await command(worker, 'next')).error).toBe('not_connected')
  } finally { await context.close() }
})