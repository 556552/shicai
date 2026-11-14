import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { shellFixture } from './shell-fixture'

async function shellVersion(page: Page, version: 'v1' | 'v2') {
  await expect(page.getByRole('heading', { name: `worker shell ${version}` })).toBeVisible()
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fixture-version').trim())).toBe(version.slice(1))
}

async function controlledBy(page: Page, version: 'v1' | 'v2') {
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toContain(`build=${version}`)
}

async function clearHttpCache(context: BrowserContext, page: Page) {
  const session = await context.newCDPSession(page)
  await session.send('Network.clearBrowserCache')
  await session.detach()
}

async function offlinePage(context: BrowserContext, origin: string, version: 'v1' | 'v2') {
  await context.setOffline(true)
  const page = await context.newPage()
  expect((await page.goto(origin))?.fromServiceWorker()).toBe(true)
  await shellVersion(page, version)
  return page
}

test('a persistent worker shell survives a full browser exit and an offline browser restart', async ({ playwright }) => {
  const fixture = await shellFixture()
  const profile = await mkdtemp(path.join(os.tmpdir(), 'rts-pwa-profile-'))
  let context: BrowserContext | undefined
  try {
    context = await playwright.chromium.launchPersistentContext(profile, { headless: true, serviceWorkers: 'allow' })
    const page = await context.newPage()
    await page.goto(fixture.origin)
    await shellVersion(page, 'v1')
    await controlledBy(page, 'v1')
    await clearHttpCache(context, page)
    const browser = context.browser()!
    // 关闭持久 context 会结束整个专用浏览器；重新启动时复用磁盘 profile。
    await context.close()
    context = undefined
    await expect.poll(() => browser.isConnected()).toBe(false)
    context = await playwright.chromium.launchPersistentContext(profile, { headless: true, serviceWorkers: 'allow', offline: true })
    await offlinePage(context, fixture.origin, 'v1')
  } finally {
    await context?.close()
    await fixture.close()
    await rm(profile, { recursive: true, force: true })
  }
})

test('an incomplete new shell keeps the old offline build until the complete replacement activates', async ({ context, page }) => {
  const fixture = await shellFixture()
  try {
    await page.goto(fixture.origin)
    await shellVersion(page, 'v1')
    await controlledBy(page, 'v1')
    fixture.publish('v2', true)
    const state = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready
      const candidate = new Promise<ServiceWorker>((resolve) => {
        registration.addEventListener('updatefound', () => resolve(registration.installing!), { once: true })
      })
      await navigator.serviceWorker.register('/sw.js?build=v2', { updateViaCache: 'none' })
      const worker = await candidate
      return await new Promise<string>((resolve) => {
        const changed = () => { if (worker.state === 'redundant' || worker.state === 'activated') resolve(worker.state) }
        worker.addEventListener('statechange', changed)
        changed()
      })
    })
    expect(state).toBe('redundant')
    await controlledBy(page, 'v1')
    await clearHttpCache(context, page)
    await page.close()
    const fallback = await offlinePage(context, fixture.origin, 'v1')

    await context.setOffline(false)
    fixture.publish('v2')
    await fallback.evaluate(() => navigator.serviceWorker.register('/sw.js?build=v2', { updateViaCache: 'none' }))
    await controlledBy(fallback, 'v2')
    await clearHttpCache(context, fallback)
    await fallback.close()
    await offlinePage(context, fixture.origin, 'v2')
  } finally {
    await fixture.close()
  }
})