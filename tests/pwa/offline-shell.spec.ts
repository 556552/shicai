import { expect, test, type BrowserContext, type Page } from '@playwright/test'

async function installedWorker(page: Page) {
  await page.goto('/')
  await expect(page.locator('input[type="password"]')).toBeVisible()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toContain('/sw.js')
  return page.evaluate(() => navigator.serviceWorker.controller!.scriptURL)
}

async function offlineColdStart(context: BrowserContext, page: Page) {
  // 清空 HTTP 缓存并关闭原页面，要求全新文档及入口依赖由 worker 缓存提供。
  const session = await context.newCDPSession(page)
  await session.send('Network.clearBrowserCache')
  await session.detach()
  await page.close()
  await context.setOffline(true)
  const coldPage = await context.newPage()
  const response = await coldPage.goto('/')
  expect(response?.fromServiceWorker()).toBe(true)
  await expect(coldPage.locator('input[type="password"]')).toBeVisible()
  await expect(coldPage.getByText('暂时无法连接服务；请恢复网络并完成访问验证')).toBeVisible()
  return coldPage
}

test('production manifest and worker install with a complete offline shell', async ({ page }) => {
  await installedWorker(page)
  const manifest = await page.evaluate(async () => {
    const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href
    if (!href) throw new Error('缺少 PWA manifest')
    return await (await fetch(href)).json() as { display: string; start_url: string; icons: { sizes: string }[] }
  })
  expect(manifest.display).toBe('standalone')
  expect(manifest.start_url).toBeTruthy()
  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
  const shellEntries = await page.evaluate(async () => {
    const keys = await caches.keys()
    const shell = keys.find((key) => key.startsWith('random-token-studio-shell-'))
    return shell ? (await (await caches.open(shell)).keys()).map((request) => new URL(request.url).pathname) : []
  })
  expect(shellEntries).toContain('/index.html')
  expect(shellEntries.some((path) => path.endsWith('.js'))).toBe(true)
  expect(shellEntries.some((path) => path.endsWith('.css'))).toBe(true)
})

test('a new offline page starts from the worker and keeps access verification locked', async ({ context, page }) => {
  await installedWorker(page)
  await offlineColdStart(context, page)
})

test('a replacement worker activates and preserves offline cold startup', async ({ context, page }) => {
  const previousWorker = await installedWorker(page)
  const nextWorker = new URL(previousWorker)
  // 更换注册 URL 触发真实安装/接管流程；应用静态产物仍使用当前构建。
  nextWorker.searchParams.set('build', `${nextWorker.searchParams.get('build') || 'runtime'}-pwa-acceptance`)
  await page.evaluate(async (url) => {
    const registration = await navigator.serviceWorker.ready
    await navigator.serviceWorker.register(url, { scope: registration.scope, updateViaCache: 'none' })
  }, nextWorker.toString())
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(nextWorker.toString())
  await offlineColdStart(context, page)
})