import { devices, expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await context.addInitScript(() => localStorage.setItem('random-token-studio-workspace-module', 'generator'))
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.app-shell.app-ready')).toBeVisible()
  await expect(page.locator('.mobile-nav')).toBeVisible()
})

// 浏览器工具栏和主屏幕模式的可用高度不同，旋转时沿用同一页面验证重排。
for (const model of ['iPhone 15', 'iPhone 15 Pro']) {
  test(`${model} 工作区铺满视口，导航与主操作避开安全区`, async ({ page }, info) => {
    const { screen, viewport } = devices[model]
    for (const [name, size, top, side, bottom] of [
      ['browser', viewport, 0, 0, 0],
      ['portrait', screen!, 59, 0, 34],
      ['landscape', { width: screen!.height, height: screen!.width }, 0, 59, 21],
      ['short', devices[model + ' landscape'].viewport, 0, 0, 0],
    ] as const) {
      await page.setViewportSize(size)
      await page.evaluate(({ top, side, bottom }) => {
        const style = document.documentElement.style
        for (const [edge, pixels] of Object.entries({ top, left: side, right: side, bottom })) {
          style.setProperty('--apple-safe-area-' + edge, pixels + 'px')
        }
      }, { top, side, bottom })
      await expect(page.getByTestId('generation-submit')).toBeInViewport({ ratio: 1 })
      await expect.poll(() => page.evaluate(({ top, side, bottom }) => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const shell = box('.app-shell')
        const nav = box('.mobile-nav')
        const inside = (rect: DOMRect) => rect.left >= side && rect.right <= innerWidth - side
        const tabs = Array.from(document.querySelectorAll('.mobile-nav-item'), tab => tab.getBoundingClientRect())
        return {
          shell: shell.left === 0 && shell.top === 0 && shell.width === innerWidth && shell.height === innerHeight,
          nav: nav.left === 0 && nav.right === innerWidth && nav.bottom === innerHeight,
          tabs: tabs.every(tab => inside(tab) && tab.height >= 44 && tab.bottom <= innerHeight - bottom),
          header: box('.entry-brand').top >= top && inside(box('.entry-brand')) && inside(box('.topbar-actions')),
          form: inside(box('.generator-home-settings')) && box('.generate-button').bottom <= nav.top,
          overflow: document.documentElement.scrollWidth > innerWidth,
        }
      }, { top, side, bottom }), name).toEqual({ shell: true, nav: true, tabs: true, header: true, form: true, overflow: false })
      await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' })
    }
  })
}

test('设置和命令面板旋转后仍避开顶部和两侧安全区', async ({ page }) => {
  await page.evaluate(() => document.documentElement.style.setProperty('--apple-safe-area-top', '59px'))
  await page.locator('[data-mobile-tab-value="more"]').click()
  await page.locator('.mobile-more-sheet').getByRole('button', { name: /^设置/ }).click()
  const close = page.getByRole('button', { name: '关闭系统设置', exact: true })
  await expect(close).toBeVisible()
  await expect.poll(() => close.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(59)
  await page.setViewportSize({ width: 852, height: 393 })
  await page.evaluate(() => {
    const style = document.documentElement.style
    style.setProperty('--apple-safe-area-top', '0px')
    for (const side of ['left', 'right']) style.setProperty('--apple-safe-area-' + side, '59px')
  })
  const inside = (el: Element) => {
    const box = el.getBoundingClientRect()
    return box.left >= 59 && box.right <= innerWidth - 59
  }
  await expect.poll(() => close.evaluate(inside)).toBe(true)
  await close.click()
  await expect(close).toBeHidden()
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('searchbox', { name: '搜索命令', exact: true })
  await expect.poll(() => search.evaluate(inside)).toBe(true)

  // 搜索后高度也要让出底栏，放大文字时至少能读完当前命令。
  await page.setViewportSize({ width: 667, height: 375 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  await search.fill('打开设置')
  const list = page.getByRole('listbox', { name: '可执行命令' })
  await expect(list.getByRole('option').first()).toBeInViewport({ ratio: 1 })
  await search.press('ArrowDown')
  await expect(list.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 })
  const nav = await page.locator('.mobile-nav').boundingBox()
  expect(await list.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(nav!.y + 1)
})

test('mobile lazy dialog fits above navigation while its tool is loading', async ({ page }) => {
  // 暂挂懒模块请求，直接观察用户实际看到的 Suspense 占位；开发与生产分包均适用。
  let release = () => {}
  const pending = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') await pending
    await route.continue()
  })
  try {
    await page.keyboard.press('ControlOrMeta+k')
    const loading = page.locator('.deferred-dialog-loading')
    await expect(loading).toBeVisible()
    await expect.poll(() => loading.evaluate((element) => {
      const panel = element.getBoundingClientRect()
      const overlay = element.parentElement!.getBoundingClientRect()
      const navigation = document.querySelector('.mobile-nav')!.getBoundingClientRect()
      return panel.bottom <= overlay.bottom + 1 && panel.bottom <= navigation.top + 1
    })).toBe(true)
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('mobile confirmation keeps close and footer controls outside safe areas', async ({ page }) => {
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--apple-safe-area-top', '59px')
    document.documentElement.style.setProperty('--apple-safe-area-bottom', '34px')
  })
  await page.locator('.mobile-nav').getByRole('button', { name: '素材', exact: true }).click()
  await page.locator('[data-material-group-id] .material-library-card-main').first().click()
  const library = page.locator('.material-library-dialog-overlay')
  await library.getByRole('button', { name: '更多素材操作', exact: true }).first().click()
  await library.getByRole('group', { name: '素材操作', exact: true }).getByRole('button', { name: '删除', exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: '删除素材', exact: true })
  await expect(confirmation).toBeVisible()
  await expect.poll(() => confirmation.evaluate((element) => {
    const header = element.querySelector('.native-dialog-header')!.getBoundingClientRect()
    const close = element.querySelector('.native-dialog-header button')!.getBoundingClientRect()
    const footerButtons = Array.from(element.querySelectorAll('.native-dialog-footer button'))
    return close.top >= 59 && close.bottom <= header.bottom
      && footerButtons.length > 0 && footerButtons.every((button) => button.getBoundingClientRect().bottom <= innerHeight - 34)
  })).toBe(true)
  await confirmation.getByRole('button', { name: '取消', exact: true }).click()
  await expect(confirmation).toBeHidden()
})

test('短横屏放大文字后生成范围的目录、素材和确认操作均可触达', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 })
  await page.locator('[data-mobile-tab-value="generator"]').click()
  const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await expect(source).toBeVisible()
  await page.evaluate(() => { document.documentElement.style.fontSize = '24px' })
  // 逐项验证滚动后的实际命中区域，避免只检查元素存在而漏掉被固定页脚遮挡的卡片。
  for (const control of [
    source.getByRole('radio', { name: '素材库', exact: true }),
    source.locator('.generator-source-group').first(),
    source.getByRole('button', { name: '应用范围', exact: true }),
  ]) {
    await control.click({ trial: true })
    await expect(control).toBeInViewport()
  }
})

test('mobile nested creation keeps its compact layout and consumes safe areas once', async ({ page }) => {
  await page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }).click()
  const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await source.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = source.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('安全区布局测试素材')
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  const save = page.getByRole('dialog', { name: '保存临时素材到素材库', exact: true })
  await save.getByRole('button', { name: '新建', exact: true }).click()
  const creation = page.getByRole('dialog', { name: '新建保存位置', exact: true })
  await expect(creation).toBeVisible()
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--apple-safe-area-top', '59px')
    document.documentElement.style.setProperty('--apple-safe-area-bottom', '34px')
  })
  await expect.poll(() => creation.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const header = getComputedStyle(element.querySelector('.native-dialog-header')!)
    return bounds.top >= 59 && bounds.bottom <= innerHeight - 34 && bounds.height < innerHeight
      && header.paddingTop === '20px'
  })).toBe(true)
  await creation.getByRole('button', { name: '取消', exact: true }).click()
  await expect(creation).toBeHidden()
})

test('open dialogs update background isolation when the mobile navigation appears', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog', { name: '命令面板', exact: true })
  const app = page.locator('#root')
  await expect(dialog).toHaveAttribute('aria-modal', 'true')
  await expect(app).toHaveAttribute('inert', '')
  // 改变宽度时已开的弹窗保持挂载，但隔离范围必须跟随实际露出的底栏。
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    await expect(dialog).toHaveAttribute('aria-modal', 'false')
    await expect(app).not.toHaveAttribute('inert')
    await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click({ trial: true })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    await expect(app).toHaveAttribute('inert', '')
  }
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(app).not.toHaveAttribute('inert')
})