import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const width of [1440, 320]) for (const fontSize of [16, 32]) {
  test(`settings keep complete labels and usable ordering actions at ${width}px and ${fontSize}px type`, async ({ browser, baseURL }, info) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 1000 }, hasTouch: width < 500, reducedMotion: 'reduce', serviceWorkers: 'block' })
    try {
      await mockFeedbackApp(context)
      const page = await context.newPage()
      await page.goto('/?workspace=generator')
      await expect(page.locator('main.app-ready')).toBeVisible({ timeout: 20000 })
      if (width < 500) {
        await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
        await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /^设置/ }).click()
      } else await page.getByLabel('打开设置', { exact: true }).click()
      const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
      await expect(dialog.locator('.system-settings-level-switch')).toBeVisible()
      await page.evaluate(async size => { document.documentElement.style.fontSize = `${size}px`; await document.fonts.ready }, fontSize)
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
        const menu = dialog.getByRole('combobox', { name: '基础设置分区', exact: true })
        const navigate = async (section: string, name: string) => {
          if (width < 500) await menu.selectOption(section)
          else await dialog.getByRole('navigation', { name: '基础设置分区' }).getByRole('button', { name, exact: true }).click()
          await expect(dialog.locator('.system-settings-drawer')).toHaveAttribute('data-basic-section', section)
        }
        await navigate('theme', '主题模式')
        if (width === 1440 && fontSize === 16) {
          const unusedSpace = await dialog.locator('.system-settings-primary').evaluate(panel => panel.getBoundingClientRect().bottom - panel.lastElementChild!.getBoundingClientRect().bottom)
          expect(unusedSpace, 'short settings sections fit their content').toBeLessThanOrEqual(24)
        }
        const labels = await dialog.locator('.system-settings-level-switch .native-segmented-option > span').evaluateAll(elements => elements.map(element => ({ available: element.clientWidth, text: element.scrollWidth })))
        expect(labels).toHaveLength(3)
        for (const label of labels) expect(label.text).toBeLessThanOrEqual(label.available + 1)
        const summary = dialog.locator('.system-settings-summary')
        expect(await summary.evaluate(element => element.scrollHeight <= element.clientHeight + 1)).toBe(true)
        await page.screenshot({ path: info.outputPath(`settings-${width}-${fontSize}-${theme}.png`) })
        await navigate('access', '界面与访问')
        const rows = dialog.locator('.workspace-order-row')
        const first = await rows.first().locator('strong').innerText()
        const second = await rows.nth(1).locator('strong').innerText()
        const up = rows.nth(1).getByRole('button', { name: /上移$/ })
        await up.scrollIntoViewIfNeeded()
        const rect = (await up.boundingBox())!
        expect(rect.height).toBeGreaterThanOrEqual(width < 500 ? 44 : 28)
        expect(rect.width).toBeGreaterThanOrEqual(44)
        await up.click()
        await expect(rows.first().locator('strong')).toHaveText(second)
        await expect(rows.nth(1).locator('strong')).toHaveText(first)
        await expect(rows.first().getByRole('button', { name: /上移$/ })).toBeDisabled()
        await rows.first().getByRole('button', { name: /下移$/ }).click()
        await expect(rows.first().locator('strong')).toHaveText(first)
        expect(await dialog.locator('.system-settings-primary').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
      }
    } finally { await context.close() }
  })
}