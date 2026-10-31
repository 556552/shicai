import { expect, test, type BrowserContext, type Locator } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function mockShell(context: BrowserContext) {
  await mockFeedbackApp(context)
  await context.route('**/api/load_timer_state', (route) => route.fulfill({ json: {
    activeSession: null, preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false }, recentRecords: [], serverNowMs: Date.now(),
  } }))
  await context.route('**/api/load_action_counter', (route) => route.fulfill({ json: {
    scopeType: 'global', scopeKey: 'topbar', name: '', note: '', actionWords: ['点击'], effectPreset: 'float', animationEnabled: false,
    hapticEnabled: false, clickCount: 0, lastClickedAtMs: null, configRevision: 1, counterEpoch: 1, createdAtMs: 1, updatedAtMs: 1,
  } }))
}

async function expectBox(locator: Locator, expected: Record<string, number>) {
  await expect.poll(async () => {
    const box = await locator.boundingBox()
    return box && Object.entries(expected).every(([key, value]) => Math.abs(box[key as keyof typeof box] - value) <= 1)
  }).toBe(true)
}

test('shared Figma header and sidebar preserve source geometry in both themes', async ({ page, context }, info) => {
  test.skip(Boolean(info.project.use.isMobile), '桌面设计稿几何，移动布局单独验收')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockShell(context)
  await page.goto('/')
  await expect(page.locator('.action-counter-trigger-copy strong')).toHaveText('0 次')
  await page.evaluate(() => document.fonts.ready)
  // 来源：GlobalHeader 82:280、Sidebar 82:372、G12 计时器；数据内容不固定成设计演示文字。
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.dataset.theme = value, theme)
    for (const [selector, box] of [
      ['.topbar', { x: 0, y: 0, width: 1440, height: 74 }],
      ['.topbar-context .workspace-identity-icon', { x: 20, y: 18, width: 38, height: 38 }],
      ['.timer-trigger', { x: 832, y: 13, width: 236, height: 48 }],
      ['.action-counter-widget', { x: 1084, y: 13, width: 168, height: 48 }],
      ['.topbar-actions', { x: 1268, y: 15, width: 152, height: 44 }],
      ['.global-search-field-row', { x: 10, y: 82, width: 252, height: 36 }],
      ['.global-search-control-row', { y: 126, height: 34 }],
      ['.module-nav-row', { y: 198, height: 52 }],
      ['.module-nav-more-toggle', { y: 470, height: 38 }],
    ] as const) await expectBox(page.locator(selector).first(), box)
    await page.locator('.timer-trigger').click()
    await expectBox(page.locator('.timer-widget .native-popover'), { x: 810, y: 64, width: 520, height: 720 })
    await page.screenshot({ path: info.outputPath(`shell-${theme}.png`) })
    await page.getByRole('button', { name: '关闭计时器', exact: true }).click()
    await expect(page.locator('.timer-trigger')).toBeFocused()
  }
})

test('shared shell controls remain reachable across phone, tablet and desktop widths', async ({ page, context }, info) => {
  test.skip(Boolean(info.project.use.isMobile), '用显式视口覆盖断点，避免设备默认视口重复')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockShell(context)
  await page.goto('/?workspace=materials')
  await expect(page.locator('main.app-ready')).toBeVisible()
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 1000]]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const mobile = width < 1024
    const trigger = page.getByRole('button', { name: mobile ? '更多操作' : '更多', exact: true }).filter({ visible: true }).first()
    await expect(trigger).toBeVisible()
    const box = await trigger.boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width)
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: mobile ? '更多应用操作' : '更多', exact: true })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: /关闭/, exact: false }).first().click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    if (width <= 780 || (width <= 920 && height <= 520)) {
      const nav = page.locator('.mobile-nav')
      await expect(nav).toBeVisible()
      expect(await nav.getByRole('button').count()).toBeLessThanOrEqual(5)
      for (const button of await nav.getByRole('button').all()) {
        const bounds = await button.boundingBox()
        expect(bounds!.width).toBeGreaterThanOrEqual(44)
        expect(bounds!.height).toBeGreaterThanOrEqual(44)
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height)
      }
    }
  }
})