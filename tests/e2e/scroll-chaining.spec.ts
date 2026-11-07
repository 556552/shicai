import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

async function pointAtVisibleContent(page: Page, target: Locator) {
  const point = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    let top = Math.max(0, rect.top)
    let bottom = Math.min(window.innerHeight, rect.bottom)
    let left = Math.max(0, rect.left)
    let right = Math.min(window.innerWidth, rect.right)
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (!/(auto|scroll|hidden|clip)/.test(getComputedStyle(parent).overflowY)) continue
      const bounds = parent.getBoundingClientRect()
      top = Math.max(top, bounds.top)
      bottom = Math.min(bottom, bounds.bottom)
      left = Math.max(left, bounds.left)
      right = Math.min(right, bounds.right)
    }
    return { x: (left + right) / 2, y: (top + bottom) / 2, height: bottom - top }
  })
  expect(point.height).toBeGreaterThan(12)
  await page.mouse.move(point.x, point.y)
}

for (const width of [1280, 390]) for (const mode of ['card', 'document'] as const) {
  test(`main result wheel chains from its heading and card boundary at ${width}px in ${mode} mode`, async ({ page }, testInfo) => {
    test.skip(Boolean(testInfo.project.use.isMobile), 'Desktop wheel input also exercises the narrow responsive layout')
    await page.setViewportSize({ width, height: width === 1280 ? 720 : 640 })
    await openCategories(page, { settings: { resultDisplayMode: mode } })
    await page.route('**/api/pick_background_asset', (route) => route.fulfill({ json: null }))
    const mobile = page.locator('.mobile-nav [data-mobile-tab-value="generator"]')
    await mobile.or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
    const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
    await source.getByRole('radio', { name: '简单生成', exact: true }).click()
    await source.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill(
      Array.from({ length: 24 }, (_, index) => `滚动验证素材 ${index + 1}。${'用于检查正文区域滚动的内容。'.repeat(5)}`).join('\n'),
    )
    await source.getByRole('button', { name: '添加到临时素材', exact: true }).click()
    await source.getByRole('button', { name: '使用临时素材', exact: true }).click()
    await page.getByRole('region', { name: '生成设置', exact: true }).getByRole('spinbutton', { name: '生成数量', exact: true }).fill('24')
    await page.getByTestId('generation-submit').click()
    const results = page.getByTestId('generation-results')
    await expect(results.locator('.media-result-card, .result-document-item').first()).toBeVisible()
    const outer = width === 1280 ? page.locator('.generator-home-page') : page.locator('.workspace')
    const heading = results.locator('.result-header')
    await heading.scrollIntoViewIfNeeded()
    const beforeHeading = await outer.evaluate((element) => element.scrollTop)
    expect(await outer.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeGreaterThan(10)
    await pointAtVisibleContent(page, heading)
    await page.mouse.wheel(0, 10_000)
    await expect.poll(() => outer.evaluate((element) => element.scrollTop)).toBeGreaterThan(beforeHeading + 10)

    const preview = results.locator('.media-result-box, .text-result-preview').first()
    // 先定位到仍有外层余量的位置，再只用真实滚轮检查正文优先和边界接续。
    await outer.evaluate((element) => { element.scrollTop = Math.max(0, element.scrollHeight - element.clientHeight - 100) })
    const beforeCard = await outer.evaluate((element) => element.scrollTop)
    let ownScroller: Locator | undefined
    for (const candidate of [preview, results.locator(':scope > .ambient-content')]) {
      const scrollable = await candidate.evaluate((element) => /auto|scroll/.test(getComputedStyle(element).overflowY)
        && element.scrollHeight - element.clientHeight > 200)
      if (scrollable) { ownScroller = candidate; break }
    }
    if (ownScroller) {
      await ownScroller.evaluate((element) => { element.scrollTop = 0 })
      await pointAtVisibleContent(page, preview)
      await page.mouse.wheel(0, 120)
      await expect.poll(() => ownScroller!.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
      expect(await outer.evaluate((element) => element.scrollTop)).toBeCloseTo(beforeCard, 0)
      // 先定位边界，再用连续真实滚轮检查浏览器的滚动接续。
      await ownScroller.evaluate((element) => { element.scrollTop = element.scrollHeight })
    }
    await pointAtVisibleContent(page, preview)
    await expect.poll(async () => {
      await page.mouse.wheel(0, 700)
      return outer.evaluate((element) => element.scrollTop)
    }).toBeGreaterThan(beforeCard + 10)

    await results.getByTestId('generation-fullscreen').click()
    const fullscreen = page.getByRole('dialog', { name: '结果预览', exact: true })
    await expect(fullscreen.locator('.media-result-card, .result-document-item').first()).toBeVisible()
    const stream = fullscreen.locator('.result-fullscreen-stream')
    const backgroundTop = await outer.evaluate((element) => element.scrollTop)
    const documentTop = await page.evaluate(() => window.scrollY)
    await pointAtVisibleContent(page, stream)
    await page.mouse.wheel(0, 400)
    await expect.poll(() => stream.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
    await stream.evaluate((element) => { element.scrollTop = element.scrollHeight })
    await page.waitForTimeout(100)
    await page.mouse.wheel(0, 10_000)
    await page.waitForTimeout(100)
    expect(await outer.evaluate((element) => element.scrollTop)).toBeCloseTo(backgroundTop, 0)
    expect(await page.evaluate(() => window.scrollY)).toBe(documentTop)
  })
}