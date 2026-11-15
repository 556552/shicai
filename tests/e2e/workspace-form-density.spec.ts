import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import { openCategories } from './material-category-fixture'

test('generation settings and empty results share a compact content height', async ({ context, page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context)
  await page.goto('/?workspace=generator')
  const scope = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  if (await scope.isVisible()) await scope.getByRole('button', { name: '取消', exact: true }).click()
  const settings = page.getByRole('region', { name: '生成设置', exact: true })
  await expect(settings).toBeVisible()
  const metrics = await settings.evaluate(element => {
    const box = element.getBoundingClientRect()
    const last = element.lastElementChild!.getBoundingClientRect()
    const result = document.querySelector('.generator-home-results')!.getBoundingClientRect()
    return { tail: box.bottom - last.bottom, height: box.height, resultHeight: result.height }
  })
  expect(metrics.tail).toBeLessThanOrEqual(18)
  expect(Math.abs(metrics.resultHeight - metrics.height)).toBeLessThanOrEqual(3)
  await page.screenshot({ path: info.outputPath('generator-compact.png') })
  for (const [width, size] of [[390, 16], [320, 32]]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, size)
    const generate = settings.getByRole('button', { name: '开始生成', exact: true })
    await generate.scrollIntoViewIfNeeded()
    await expect(generate).toBeInViewport()
    expect(await settings.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  }
})

test('a short library form leaves no fixed shell below its actions', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openCategories(page)
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('dialog', { name: '素材库内容', exact: true }).getByRole('button', { name: '启用子库', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '素材库形式', exact: true })
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate(element => element.getBoundingClientRect().bottom - element.querySelector('.native-dialog-footer')!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: info.outputPath('library-mode-compact.png') })
  await page.evaluate(() => { document.documentElement.style.fontSize = '32px' })
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const select = dialog.getByRole('combobox', { name: '素材库形式', exact: true })
    await select.scrollIntoViewIfNeeded()
    await expect(select).toBeInViewport()
    await expect(dialog.getByRole('button', { name: '保存形式', exact: true })).toBeInViewport()
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  }
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
})