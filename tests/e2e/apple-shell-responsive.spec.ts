import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

// 共用真实外壳与后端 fixture，覆盖手机、横屏和夹在两套布局之间的平板断点。
test('Apple shell keeps tab labels below icons and tablet tools in their own row', async ({ context, page }, testInfo) => {
  await mockFeedbackApp(context, { data: {
    quoteItems: [{ id: 1, groupId: 1, value: '少量、持续、可验证。', enabled: true, weight: 1, tags: [], createdAt: '2026-10-30 10:00:00', updatedAt: '2026-10-30 10:00:00' }],
  } })
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible({ timeout: 15_000 })

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const tabs = page.locator('.mobile-nav-item')
    await expect(tabs.first()).toBeVisible()
    const geometry = await tabs.evaluateAll((buttons) => buttons.map((button) => {
      const icon = button.firstElementChild!.getBoundingClientRect()
      const label = button.lastElementChild!.getBoundingClientRect()
      return { separation: label.top - icon.bottom, centerOffset: Math.abs(label.x + label.width / 2 - icon.x - icon.width / 2) }
    }))
    for (const tab of geometry) {
      expect(tab.separation).toBeGreaterThanOrEqual(-1)
      expect(tab.centerOffset).toBeLessThanOrEqual(1)
    }
    await page.screenshot({ path: testInfo.outputPath(`shell-${width}.png`) })
  }

  // 短屏带语录时也应能直接点击生成，无需先向上滑动。
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(page.locator('.topbar-entry-quote')).toBeVisible()
  await expect(page.getByTestId('generation-submit')).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('shell-short.png') })

  await page.setViewportSize({ width: 820, height: 1180 })
  await expect(page.locator('.topbar-entry')).toHaveCount(0)
  const contextBox = await page.locator('.topbar-context').boundingBox()
  const quoteBox = await page.locator('.topbar > .quote-widget').boundingBox()
  expect(contextBox).not.toBeNull()
  expect(quoteBox).not.toBeNull()
  expect(quoteBox!.y).toBeGreaterThanOrEqual(contextBox!.y + contextBox!.height - 1)
  await expect(page.locator('.topbar > .topbar-activity-rail')).toBeVisible()
  const settingsBox = await page.locator('.generator-home-settings').boundingBox()
  const resultsBox = await page.locator('.generator-home-results').boundingBox()
  expect(resultsBox!.width).toBeCloseTo(settingsBox!.width, 0)
  expect(resultsBox!.y).toBeGreaterThanOrEqual(settingsBox!.y + settingsBox!.height)
  await page.screenshot({ path: testInfo.outputPath('shell-tablet.png') })

  await page.setViewportSize({ width: 844, height: 390 })
  await expect(page.locator('.topbar-entry')).toBeVisible()
  await expect(page.locator('.topbar-entry-quote')).toBeHidden()
  await expect(page.locator('.mobile-nav')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('shell-landscape.png') })
})

test('phone toolbar keeps the complete competition title and actions in view', async ({ context, page }) => {
  await mockFeedbackApp(context)
  await context.route('**/api/list_competition_runs', (route) => route.fulfill({ json: { items: [], hasMore: false } }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?workspace=competition')
  const title = page.locator('.topbar-context-copy small')
  await expect(title).toHaveText('模拟排行榜')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(title).toBeVisible()
    expect(await title.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    await expect(page.locator('.topbar-actions')).toBeInViewport({ ratio: 1 })
  }

  // 放大文字后，标题独占首行，纯图标入口仍在同一行并保留触控尺寸。
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  const buttons = page.locator('.topbar :is(.topbar-activity-rail, .topbar-actions) button:visible')
  await expect(buttons).toHaveCount(5)
  const bounds = await buttons.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
  for (const box of bounds) {
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    expect(Math.abs(box.y + box.height / 2 - bounds[0].y - bounds[0].height / 2)).toBeLessThanOrEqual(1)
  }
})

test('Apple more menu icons inherit the action color in both themes', async ({ context, page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockFeedbackApp(context)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: '更多', exact: true }).click()
  const settings = page.locator('.topbar-more-dialog').getByRole('button', { name: '设置', exact: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value }, theme)
    const icon = settings.locator('.native-asset-icon')
    await expect(icon).toBeVisible()
    expect(await icon.evaluate((element) => getComputedStyle(element).color)).toBe(await settings.evaluate((element) => getComputedStyle(element).color))
  }
})

// 检查器占用的内容宽度同样参与重排，不能只判断整个浏览器窗口。
test('Apple generator preserves readable cards with the inspector opened and closed', async ({ context, page }, testInfo) => {
  test.setTimeout(60_000)
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible({ timeout: 15_000 })
  for (const width of [1024, 1100, 1280, 1680]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const inspector of [false, true]) {
      if (inspector) {
        await page.getByRole('button', { name: '更多', exact: true }).click()
        await page.locator('.topbar-more-dialog').getByRole('button', { name: '检查器', exact: true }).click()
        await expect(page.locator('#workspace-inspector')).toBeVisible()
      }
      const layout = await page.locator('.generator-home-page').evaluate((pageRoot) => {
        const settings = pageRoot.querySelector('.generator-home-settings')!.getBoundingClientRect()
        const results = pageRoot.querySelector('.generator-home-results')!.getBoundingClientRect()
        return { settingsWidth: settings.width, resultsWidth: results.width, overlap: settings.right > results.left + 1 && settings.bottom > results.top + 1, overflow: document.documentElement.scrollWidth > innerWidth }
      })
      expect(layout.settingsWidth).toBeGreaterThanOrEqual(299)
      expect(layout.resultsWidth).toBeGreaterThanOrEqual(299)
      expect(layout.overlap).toBe(false)
      expect(layout.overflow).toBe(false)
      if (width === 1680 && !inspector) expect(layout.settingsWidth).toBe(300)
      await page.screenshot({ path: testInfo.outputPath(`generator-${width}-${inspector ? 'inspector' : 'content'}.png`) })
      if (inspector) await page.locator('#workspace-inspector').getByRole('button', { name: '关闭检查器', exact: true }).click()
    }
  }
  // 先加载桌面生成页，再触发移动导航样式，左右仍应留白。
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('.mobile-nav')).toBeVisible()
  await expect.poll(() => page.locator('.generator-home-heading').evaluate(node => {
    const bounds = node.getBoundingClientRect()
    return bounds.left > 0 && bounds.right < innerWidth
  })).toBe(true)
})