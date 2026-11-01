import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('Figma timer popover follows its anchor offset and stays inside resized viewports', async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await context.route('**/api/load_timer_state', (route) => route.fulfill({ json: {
    activeSession: null,
    preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false },
    recentRecords: [],
    serverNowMs: Date.now(),
  } }))
  await page.goto('/')
  const trigger = page.locator('.timer-trigger')
  await trigger.click()
  const popover = page.locator('.timer-widget .native-popover')
  await expect(popover.getByRole('button', { name: '开始计时', exact: true })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  // 对齐设计的横向偏移属于触发器，不绑定单一屏幕坐标；窄屏仍由公共浮层约束。
  for (const width of [1440, 1280, 1100, 1024]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(async () => {
      const anchor = await trigger.boundingBox()
      const box = await popover.boundingBox()
      if (!anchor || !box) return Infinity
      const expected = Math.max(8, Math.min(anchor.x - 22, width - box.width - 8))
      return Math.abs(box.x - expected)
    }).toBeLessThanOrEqual(0.5)
    const box = await popover.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(8)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width - 8)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.timer-sheet')).toBeVisible()
  await expect(popover).toHaveCount(0)
  await page.locator('.timer-sheet').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.locator('.timer-sheet')).toHaveCount(0)
})

test('timer modes keep complete labels with large text', async ({ page, context, isMobile }, info) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1440, height: 1000 })
  await mockFeedbackApp(context, { data: { settings: { theme: isMobile ? 'dark' : 'light' } } })
  await context.route('**/api/load_timer_state', route => route.fulfill({ json: {
    activeSession: null, preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false }, recentRecords: [], serverNowMs: Date.now(),
  } }))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.locator('.timer-trigger').click()
  const panel = page.locator('.timer-panel')
  await panel.getByLabel('计时名称', { exact: true }).fill('阅读计时')
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  const modes = panel.getByRole('radiogroup', { name: '计时模式' })
  const labels = await modes.locator('button > span').evaluateAll(elements => elements.map(element => ({ width: element.clientWidth, text: element.scrollWidth })))
  for (const label of labels) expect(label.text).toBeLessThanOrEqual(label.width + 1)
  await modes.getByRole('radio', { name: '无限计时', exact: true }).click()
  await expect(panel.getByLabel('目标分钟', { exact: true })).toHaveCount(0)
  await modes.getByRole('radio', { name: '正向计时', exact: true }).click()
  await panel.getByRole('button', { name: '开始计时', exact: true }).click({ trial: true })
  await modes.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('timer-large-text.png'), scale: 'css' })
})