import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test('Figma timer popover follows its anchor offset and stays inside resized viewports', async ({ page, context }, testInfo) => {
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
  await popover.getByRole('radio', { name: '倒计时', exact: true }).click()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: testInfo.outputPath('timer-desktop.png') })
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
  await page.screenshot({ path: testInfo.outputPath('timer-phone.png') })
  await page.locator('.timer-sheet').getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.locator('.timer-sheet')).toHaveCount(0)
})