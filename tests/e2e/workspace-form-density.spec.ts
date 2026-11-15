import { expect, test } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import { openCategories } from './material-category-fixture'

for (const emptyLibrary of [false, true]) test(`generation settings and empty results share a compact content height with an ${emptyLibrary ? 'empty' : 'available'} library`, async ({ context, page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockFeedbackApp(context, emptyLibrary ? { data: { groups: [], items: [], activeGroupId: null, materialPage: { total: 0, limit: 120, offset: 0, hasMore: false } } } : {})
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

test('long library descriptions keep the complete form and actions reachable in narrow and landscape viewports', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openCategories(page, { groups: [{ id: 1, name: '跨部门知识资料与长期复习计划'.repeat(12).slice(0, 120), categoryId: 1, contentMode: 'direct' }] })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  await page.getByRole('dialog', { name: '素材库内容', exact: true }).getByRole('button', { name: '启用子库', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '素材库形式', exact: true })
  for (const [width, height, fontSize] of [[320, 844, 32], [667, 375, 16], [667, 375, 32], [844, 390, 32]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    // 使用可保存的120字名称；完整说明和按钮可纵向到达，不裁掉来源信息。
    const field = dialog.getByRole('combobox', { name: '素材库形式', exact: true })
    // WebKit 切换横竖屏与字号后异步重排，按最终布局验证完整可达。
    await expect(async () => {
      await field.evaluate(element => element.scrollIntoView({ block: 'center' }))
      await expect(field).toBeInViewport({ ratio: 1, timeout: 500 })
    }).toPass({ timeout: 5000 })
    for (const name of ['保存形式', '取消']) {
      const action = dialog.getByRole('button', { name, exact: true })
      await action.scrollIntoViewIfNeeded()
      await expect(action).toBeInViewport({ ratio: 1 })
      await action.click({ trial: true })
    }
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await page.screenshot({ path: info.outputPath(`long-form-${width}-${fontSize}.png`) })
  }
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
})