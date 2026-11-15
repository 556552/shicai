import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const workspace of ['exam', 'knowledge']) {
  test(`${workspace} editor follows content while retaining a reachable footer`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' })
    try {
      await mockFeedbackApp(context)
      const page = await context.newPage()
      await page.goto(`/?workspace=${workspace}`, { waitUntil: 'domcontentloaded' })
      await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
      await page.getByRole('button', { name: '添加知识', exact: true }).first().click()
      const dialog = page.getByRole('dialog')
      const body = dialog.locator('.native-dialog-body')
      const form = body.locator('form')
      await expect(form).toBeVisible()
      // 内容高度未超出视口时，正文只保留已有内边距，不再撑出固定高度空壳。
      const emptySpace = await body.evaluate((element) => element.clientHeight - element.querySelector('form')!.getBoundingClientRect().height - Number.parseFloat(getComputedStyle(element).paddingTop) - Number.parseFloat(getComputedStyle(element).paddingBottom))
      expect(emptySpace).toBeLessThanOrEqual(1)
      await page.screenshot({ path: testInfo.outputPath(`${workspace}-desktop.png`) })
      if (workspace === 'knowledge') {
        await dialog.getByRole('button', { name: '添加知识', exact: true }).click()
        await expect(form).toHaveAttribute('data-invalid')
        const errorSpace = await body.evaluate((element) => element.clientHeight - element.querySelector('form')!.getBoundingClientRect().height - Number.parseFloat(getComputedStyle(element).paddingTop) - Number.parseFloat(getComputedStyle(element).paddingBottom))
        expect(errorSpace).toBeLessThanOrEqual(1)
      }
      for (const fontSize of [16, 32]) {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
        // 移动样式按需加载后再确认最后一项可滚入正文区域。
        await expect.poll(() => body.evaluate((element) => {
          element.scrollTop = element.scrollHeight
          return element.querySelector('form')!.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom
        })).toBeLessThanOrEqual(1)
        const bounds = await dialog.evaluate((element) => {
          const rect = element.getBoundingClientRect(), footer = element.querySelector('.native-dialog-footer')!.getBoundingClientRect()
          return { left: rect.left, right: rect.right, bottom: footer.bottom, top: footer.top }
        })
        expect(bounds.left).toBeGreaterThanOrEqual(-1)
        expect(bounds.right).toBeLessThanOrEqual(391)
        expect(bounds.top).toBeGreaterThanOrEqual(0)
        expect(bounds.bottom).toBeLessThanOrEqual(845)
        await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeVisible()
      }
      await page.screenshot({ path: testInfo.outputPath(`${workspace}-mobile-large-text.png`) })
    } finally { await context.close() }
  })
}

test('auxiliary cards use a single spacing source without shrinking controls', async ({ browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' })
  try {
    await mockFeedbackApp(context, { data: { settings: { memoryEnabled: true } } })
    await context.route('**/api/list_competition_runs', (route) => route.fulfill({ json: { items: [], hasMore: false } }))
    await context.route('**/api/load_config_templates', (route) => route.fulfill({ json: [] }))
    await context.route('**/api/load_learning_overview', (route) => route.fulfill({ json: {
      activeSession: null, dueReviews: [], recentSessions: [], skillStates: [],
      stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] },
    } }))
    const page = await context.newPage()
    await page.goto('/?workspace=competition', { waitUntil: 'domcontentloaded' })
    const cards = page.locator('.competition-input-panel > .competition-card')
    await expect(cards.first()).toBeVisible()
    const spacing = await cards.evaluateAll((elements) => ({ actual: elements[1].getBoundingClientRect().top - elements[0].getBoundingClientRect().bottom, expected: Number.parseFloat(getComputedStyle(elements[0].parentElement!).rowGap) }))
    expect(spacing.actual).toBeCloseTo(spacing.expected, 0)
    await page.goto('/?workspace=memory', { waitUntil: 'domcontentloaded' })
    await page.getByRole('radio', { name: '练习', exact: true }).click()
    const builder = page.locator('.learning-practice-builder')
    await expect(builder).toBeVisible()
    const start = builder.locator(':scope > .native-action-button')
    const bounds = await start.boundingBox()
    expect(bounds!.height).toBeGreaterThanOrEqual(36)
    const recommendation = await page.locator('.learning-recommended > header').boundingBox()
    expect(recommendation!.y + recommendation!.height).toBeLessThanOrEqual(900)
    await page.screenshot({ path: testInfo.outputPath('learning-practice-desktop.png') })
  } finally { await context.close() }
})