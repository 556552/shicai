import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const width of [1440, 390]) for (const theme of ['light', 'dark'] as const) {
  test(`learning controls and competition labels remain readable at ${width}px in ${theme}`, async ({ browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 1000 }, hasTouch: width < 500, colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block' })
    try {
      await mockFeedbackApp(context, { data: { settings: { theme, memoryEnabled: true } } })
      await context.route('**/api/load_config_templates', (route) => route.fulfill({ json: [] }))
      await context.route('**/api/load_learning_overview', (route) => route.fulfill({ json: {
        activeSession: null, dueReviews: [], recentSessions: [], skillStates: [],
        stats: { attemptCount: 0, averageScore: 0, completedSessions: 0, confidenceGap: 0, hintRate: 0, todayMinutes: 0, weakErrors: [] },
      } }))
      await context.route('**/api/list_competition_runs', (route) => route.fulfill({ json: { items: [], hasMore: false } }))
      const page = await context.newPage()
      await page.goto('/?workspace=memory', { waitUntil: 'domcontentloaded' })
      await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 15_000 })
      await page.getByRole('radio', { name: '练习', exact: true }).click()
      const fields = page.locator('.learning-goal-picker select, .learning-practice-builder > .native-action-button, .learning-method-card > .native-action-button')
      await expect(fields.first()).toBeVisible()
      for (const fontSize of [16, 32]) {
        await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
        const sizes = await fields.evaluateAll((elements) => elements.map((element) => {
          const style = getComputedStyle(element)
          return { height: element.getBoundingClientRect().height, contentHeight: element.clientHeight, lineHeight: Number.parseFloat(style.lineHeight) }
        }))
        for (const size of sizes) {
          if (width < 500) expect(size.height).toBeGreaterThanOrEqual(44)
          else if (fontSize === 16) expect(size.height).toBe(36)
          expect(size.contentHeight).toBeGreaterThanOrEqual(size.lineHeight)
        }
      }
      await fields.first().scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath('learning-large-text.png') })
      await page.goto('/?workspace=competition', { waitUntil: 'domcontentloaded' })
      const tabs = page.getByRole('radiogroup', { name: '模拟竞争视图' })
      await expect(tabs).toBeVisible()
      for (const fontSize of [16, 32]) {
        await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
        const labels = await tabs.locator('.native-segmented-option > span').evaluateAll((elements) => elements.map((element) => ({ client: element.clientWidth, scroll: element.scrollWidth })))
        for (const label of labels) expect(label.scroll).toBeLessThanOrEqual(label.client + 1)
        const box = await tabs.boundingBox()
        expect(box!.x + box!.width).toBeLessThanOrEqual(width)
        if (width > 500 && fontSize === 16) expect(box!.width).toBe(350)
      }
      // 换行只改变标签排版，方向键和滑块仍使用共用分段控件。
      await tabs.getByRole('radio').first().focus()
      await page.keyboard.press('End')
      await expect(tabs.getByRole('radio', { name: '模拟历史', exact: true })).toBeFocused()
      await page.keyboard.press('Home')
      await expect(tabs.getByRole('radio', { name: '录入与配置', exact: true })).toBeFocused()
      await page.screenshot({ path: testInfo.outputPath('competition-large-text.png') })
    } finally { await context.close() }
  })
}