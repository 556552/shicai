import { expect, test, type BrowserContext, type Locator } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import { resolvedCssLength } from './css-length'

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
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.action-counter-trigger-copy strong')).toHaveText('0 次')
  await page.evaluate(() => document.fonts.ready)
  // 紧凑外壳已采用共享尺寸令牌；校验控件几何与对齐，不锁死旧稿的绝对横坐标。
  const tokens = Object.fromEntries(await Promise.all(Object.entries({
    toolbar: '--apple-toolbar-height', sidebar: '--apple-sidebar-width', row: '--apple-sidebar-row-height',
    control: '--apple-control-height', icon: '--apple-space-8', activity: '--apple-control-height-stacked', touch: '--apple-touch-height',
  }).map(async ([key, property]) => [key, await resolvedCssLength(page, property)])))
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
    const search = page.locator('.global-search-field-row .native-search-input')
    await search.focus()
    await expect(search).toHaveCSS('box-shadow', 'none')
    await expect(page.locator('.global-search-field-row .native-search-field')).not.toHaveCSS('box-shadow', 'none')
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
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [932, 430], [956, 440], [1023, 520], [1024, 520], [1023, 521], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 1000]]) {
    await page.setViewportSize({ width, height })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const mobile = width < 1024
    const trigger = page.getByRole('button', { name: mobile ? '更多操作' : '更多', exact: true }).filter({ visible: true }).first()
    await expect(trigger).toBeVisible()
    await expect.poll(async () => {
      const box = await trigger.boundingBox()
      return box && box.x >= 0 && box.x + box.width <= width
    }).toBe(true)
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: mobile ? '更多操作' : '更多', exact: true })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: /关闭/, exact: false }).first().click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    if (width <= 780 || (width <= 1023 && height <= 520)) {
      const nav = page.locator('.mobile-nav')
      await expect(nav).toBeVisible()
      expect(await nav.getByRole('button').count()).toBeLessThanOrEqual(5)
      for (const button of await nav.getByRole('button').all()) {
        const bounds = await button.boundingBox()
        expect(bounds!.width).toBeGreaterThanOrEqual(44)
        expect(bounds!.height).toBeGreaterThanOrEqual(44)
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height)
      }
    } else {
      await expect(page.locator('.mobile-nav')).toBeHidden()
    }
  }
})

test('shell labels and material actions stay readable at doubled text size', async ({ page, context }, info) => {
  test.skip(Boolean(info.project.use.isMobile), '显式视口覆盖文字缩放，触屏命中另行验收')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockShell(context)
  await page.goto('/?workspace=materials')
  await expect(page.locator('.material-library-header-actions')).toBeVisible({ timeout: 20000 })
  const organize = page.locator('.material-library-header-actions button[aria-pressed]')
  await organize.click()
  await expect(organize).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(0, 0)
  // 等选中态过渡结束再对照悬停色，避免比较到两帧不同的中间色。
  const organizeFill = () => organize.evaluate(async element => {
    await Promise.all(element.getAnimations().map(animation => animation.finished))
    return getComputedStyle(element).backgroundColor
  })
  const selectedFill = await organizeFill()
  await organize.hover()
  expect(await organizeFill()).toBe(selectedFill)
  await organize.click()
  await page.evaluate(async () => { document.documentElement.style.fontSize = '32px'; await document.fonts.ready })
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    // 读取文字 Range，而不是包含伪元素命中区的 scrollHeight，避免把透明触控扩展误判为溢出。
    const selectors = width >= 1024
      ? ['.timer-trigger-copy', '.action-counter-trigger-copy', '.sidebar-system-button > span:not(.sidebar-design-glyph)']
      : ['.topbar-context-copy small']
    for (const selector of selectors) {
      const label = page.locator(selector).first()
      await expect(label).toBeVisible()
      expect(await label.evaluate(element => {
        const range = document.createRange(); range.selectNodeContents(element)
        const text = range.getBoundingClientRect(), box = element.getBoundingClientRect()
        const control = element.closest('button')?.getBoundingClientRect() ?? box
        return text.top >= control.top - 1 && text.bottom <= control.bottom + 1
      }), `${width}px: ${selector} vertical text bounds`).toBe(true)
    }
    for (const button of await page.locator('.material-library-header-actions > .native-action-button').all()) {
      expect(await button.evaluate(element => {
        const range = document.createRange(); range.selectNodeContents(element)
        const text = range.getBoundingClientRect(), box = element.getBoundingClientRect()
        return box.left >= 0 && box.right <= innerWidth && text.left >= box.left - 1 && text.right <= box.right + 1 && text.top >= box.top - 1 && text.bottom <= box.bottom + 1
      })).toBe(true)
    }
    if (width < 1024) {
      const touch = await resolvedCssLength(page, '--apple-touch-height')
      await expectBox(page.locator('.timer-trigger'), { width: touch, height: touch })
      const controls = await page.locator('.topbar button:visible').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().toJSON()))
      for (let index = 0; index < controls.length; index += 1) {
        const box = controls[index]
        expect(box.x >= 0 && box.right <= width).toBe(true)
        for (const other of controls.slice(index + 1)) expect(Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 && Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1).toBe(false)
      }
    }
    await page.screenshot({ path: info.outputPath(`shell-text-200-${width}.png`) })
  }
})

test('mobile entry brand stays contained at doubled text size', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockShell(context)
  await page.goto('/?workspace=generator')
  await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.entry-brand-copy')).toBeVisible({ timeout: 20000 })
  await page.evaluate(async () => { document.documentElement.style.fontSize = '32px'; await document.fonts.ready })
  const metrics = await page.locator('.entry-brand').evaluate(element => {
    const box = element.getBoundingClientRect()
    const title = element.querySelector('strong')!, tagline = element.querySelector('small')!
    const range = document.createRange(); range.selectNodeContents(title)
    return { titleHeight: range.getBoundingClientRect().height, titleLine: parseFloat(getComputedStyle(title).lineHeight),
      titleWidth: title.scrollWidth, availableWidth: title.clientWidth, taglineRight: tagline.getBoundingClientRect().right, right: box.right }
  })
  expect(metrics.titleHeight).toBeLessThanOrEqual(metrics.titleLine + 1)
  expect(metrics.titleWidth).toBeLessThanOrEqual(metrics.availableWidth + 1)
  expect(metrics.taglineRight).toBeLessThanOrEqual(metrics.right + 1)
  await page.screenshot({ path: info.outputPath('mobile-brand-text-200.png') })
})