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
    return box && Object.fromEntries(Object.entries(expected).map(([key, value]) => [key, Math.abs(box[key as keyof typeof box] - value) <= 1 ? value : box[key as keyof typeof box]]))
  }).toEqual(expected)
}

test('shared header and sidebar preserve compact token geometry in both themes', async ({ page, context }, info) => {
  test.skip(Boolean(info.project.use.isMobile), '桌面设计稿几何，移动布局单独验收')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockShell(context)
  await page.goto('/')
  await expect(page.locator('.action-counter-trigger-copy strong')).toHaveText('0 次')
  await page.evaluate(() => document.fonts.ready)
  // 紧凑外壳已采用共享尺寸令牌；校验控件几何与对齐，不锁死旧稿的绝对横坐标。
  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement)
    const px = (name: string) => parseFloat(style.getPropertyValue(name))
    return { toolbar: px('--apple-toolbar-height'), sidebar: px('--apple-sidebar-width'), row: px('--apple-sidebar-row-height'), control: px('--apple-control-height'), icon: px('--apple-space-8'), activity: px('--apple-space-10'), touch: px('--apple-touch-height') }
  })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.dataset.theme = value, theme)
    for (const [selector, box] of [
      ['.topbar', { x: 0, y: 0, width: 1440, height: tokens.toolbar }],
      ['.topbar-context .workspace-identity-icon', { width: tokens.icon, height: tokens.icon }],
      ['.timer-trigger', { width: 236, height: tokens.activity }],
      ['.action-counter-widget', { width: 168, height: tokens.activity }],
      ['.topbar-actions', { height: tokens.touch }],
      ['.global-search-field-row', { x: 10, y: tokens.toolbar + 8, width: tokens.sidebar - 20, height: tokens.control }],
      ['.module-nav-row', { height: tokens.row }],
    ] as const) await expectBox(page.locator(selector).first(), box)
    const alignment = await page.evaluate(() => {
      const boxes = ['.topbar-context .workspace-identity-icon', '.timer-trigger', '.action-counter-widget', '.topbar-actions'].map(selector => document.querySelector(selector)!.getBoundingClientRect())
      const bar = document.querySelector('.topbar')!.getBoundingClientRect()
      return { centers: boxes.map(box => Math.abs(box.y + box.height / 2 - bar.y - bar.height / 2)), gaps: boxes.slice(1).map((box, index) => box.left - boxes[index].right) }
    })
    expect(alignment.centers.every(offset => offset <= 1)).toBe(true)
    expect(alignment.gaps.every(gap => gap >= 8)).toBe(true)
    await page.locator('.timer-trigger').click()
    const anchor = (await page.locator('.timer-trigger').boundingBox())!
    await expectBox(page.locator('.timer-widget .native-popover'), { x: Math.max(8, Math.min(anchor.x - 22, 1440 - 520 - 8)), y: anchor.y + anchor.height + 3, width: 520, height: 720 })
    await page.screenshot({ path: info.outputPath(`shell-${theme}.png`) })
    await page.getByRole('button', { name: '关闭计时器', exact: true }).click()
    await expect(page.locator('.timer-trigger')).toBeFocused()
    await page.locator('.timer-trigger').click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.timer-widget .native-popover')).toBeHidden()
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
    const dialog = page.getByRole('dialog', { name: mobile ? '更多操作' : '更多', exact: true })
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