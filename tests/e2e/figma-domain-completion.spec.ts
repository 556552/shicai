import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'

for (const width of [1440, 390]) {
  test(`Figma calendar input error returns to the preserved input at ${width}px`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    await mockFeedbackApp(context)
    await page.goto('/?workspace=bazi')
    await expect(page.locator('main.app-ready')).toBeVisible()
    const glyph = page.locator('.bazi-empty-glyph [data-design-state-icon="calendar"]')
    await expect(glyph).toHaveCSS('width', '48px')
    await expect(glyph).toHaveCSS('height', '48px')
    const date = page.getByLabel('公历出生日期', { exact: true })
    const zone = page.getByRole('combobox', { name: /^出生地时区/ })
    await date.fill('2000-01-01')
    await zone.fill('Invalid/TimeZone')
    await page.getByRole('button', { name: '生成候选', exact: true }).click()
    const error = page.locator('.bazi-message-error')
    await expect(error).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('calendar-error.png') })
    await page.getByRole('button', { name: '返回输入', exact: true }).click()
    await expect(error).toHaveCount(0)
    await expect(date).toBeFocused()
    await expect(date).toHaveValue('2000-01-01')
    await expect(zone).toHaveValue('Invalid/TimeZone')
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
  })
}

for (const width of [1440, 390]) {
  test(`Figma calendar archive confirmation supports cancel and retry at ${width}px`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mockFeedbackApp(context)
    await page.goto('/?workspace=bazi')
    await expect(page.locator('main.app-ready')).toBeVisible()
    await page.getByLabel('公历出生日期', { exact: true }).fill('2000-01-01')
    await page.getByRole('button', { name: '生成候选', exact: true }).click()
    const name = page.getByRole('textbox', { name: '档案名称', exact: true })
    await expect(page.getByRole('button', { name: '保存当前命盘', exact: true })).toBeEnabled()
    await name.fill('本地档案验收')
    await page.getByRole('button', { name: '保存当前命盘', exact: true }).click()
    const remove = page.getByRole('button', { name: '删除档案 本地档案验收', exact: true })
    await remove.click()
    const dialog = page.getByRole('dialog', { name: '删除本机档案', exact: true })
    await page.screenshot({ path: testInfo.outputPath('calendar-archive-confirm.png') })
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(remove).toBeFocused()
    await remove.click()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(remove).toBeFocused()
    await page.evaluate(() => {
      const original = Storage.prototype.setItem
      let failed = false
      Storage.prototype.setItem = function (key, value) {
        if (key === 'random-token-studio-bazi-archives-v2' && !failed) {
          failed = true
          throw new Error('档案写入暂不可用')
        }
        return original.call(this, key, value)
      }
    })
    await remove.click()
    await dialog.getByRole('button', { name: '删除档案', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('档案写入暂不可用')
    await dialog.getByRole('button', { name: '删除档案', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(remove).toHaveCount(0)
    await expect(name).toBeFocused()
  })
}

test('Figma exam boundary note uses the exact 14px design glyph', async ({ context, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await mockFeedbackApp(context)
  await page.goto('/?workspace=exam')
  await expect(page.locator('main.app-ready')).toBeVisible()
  const glyph = page.locator('.exam-boundary-note [data-design-state-icon="note"]')
  await expect(glyph).toHaveCSS('width', '14px')
  await expect(glyph).toHaveCSS('height', '14px')
  expect(await glyph.evaluate((element) => getComputedStyle(element).maskImage)).toMatch(/^url\(/)
  await glyph.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('exam-boundary-note.png') })
})