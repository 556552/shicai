import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

async function expectInViewport(panel: Locator) {
  await expect.poll(() => panel.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const viewport = window.visualViewport!
    const fits = rect.top >= viewport.offsetTop - 1 && rect.bottom <= viewport.offsetTop + viewport.height + 1
      && rect.left >= viewport.offsetLeft - 1 && rect.right <= viewport.offsetLeft + viewport.width + 1
    return fits ? null : { top: rect.top, bottom: rect.bottom, height: rect.height, viewportTop: viewport.offsetTop, viewportHeight: viewport.height, style: (element as HTMLElement).style.cssText, parentStyle: element.parentElement?.style.cssText }
  })).toBeNull()
}

async function setKeyboardViewport(page: Page, open: boolean) {
  await page.evaluate((compressed) => {
    const viewport = window.visualViewport!
    if (compressed) {
      Object.defineProperties(viewport, {
        height: { configurable: true, value: 280 }, offsetTop: { configurable: true, value: 80 },
      })
    } else {
      delete (viewport as unknown as Record<string, unknown>).height
      delete (viewport as unknown as Record<string, unknown>).offsetTop
    }
    viewport.dispatchEvent(new Event('resize'))
  }, open)
}

for (const width of [390, 1024, 1366]) {
  test(`settings and command dialogs remain reachable above the keyboard at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockFeedbackApp(context)
    await page.goto('/')
    await expect(page.locator('.app-shell.app-ready')).toBeVisible()
    if (await page.locator('.mobile-nav').isVisible()) {
      await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
      await page.locator('.mobile-more-sheet').getByRole('button', { name: /^设置/ }).click()
    } else await page.getByLabel('打开设置', { exact: true }).click()
    const settings = page.getByRole('dialog', { name: '系统设置', exact: true })
    await expect(settings).toBeVisible()
    const drawer = settings.locator('.system-settings-drawer')
    const original = await drawer.evaluate((element) => (element as HTMLElement).style.cssText)
    await setKeyboardViewport(page, true)
    await expectInViewport(drawer)
    await setKeyboardViewport(page, false)
    await expect.poll(() => drawer.evaluate((element) => (element as HTMLElement).style.cssText)).toBe(original)
    await settings.getByRole('button', { name: '关闭系统设置', exact: true }).click()
    await expect(settings).toBeHidden()

    await page.keyboard.press('ControlOrMeta+k')
    const command = page.locator('.command-palette-dialog')
    await expect(command).toBeVisible()
    const commandStyles = await command.evaluate((element) => (element as HTMLElement).style.cssText)
    await setKeyboardViewport(page, true)
    await expectInViewport(command)
    await setKeyboardViewport(page, false)
    await expect.poll(() => command.evaluate((element) => (element as HTMLElement).style.cssText)).toBe(commandStyles)
    await page.keyboard.press('Escape')
    await expect(command).toBeHidden()
  })
}

test('landscape import content scrolls all footer actions into view', async ({ context, page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await page.goto('/')
  await page.locator('.mobile-nav').getByRole('button', { name: '素材', exact: true }).click()
  await page.locator('[data-import-tasks-trigger]').click()
  await page.locator('.import-tasks-sheet').getByRole('button', { name: '新建导入', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '文档导入拆分', exact: true })
  await expect(dialog).toBeVisible()
  const footer = dialog.locator('.document-import-footer')
  await footer.scrollIntoViewIfNeeded()
  await expectInViewport(footer)
  await expect.poll(() => dialog.locator('.document-import-content').evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await dialog.getByTitle('关闭', { exact: true }).click()
  await expect(dialog).toBeHidden()
})