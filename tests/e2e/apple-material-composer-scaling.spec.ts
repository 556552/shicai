import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockFeedbackApp } from './feedback-fixture'
import { resolvedCssLength } from './css-length'

test.use({ reducedMotion: 'reduce' })

async function openComposer(page: Page) {
  await page.goto('/?workspace=materials')
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const composer = page.locator('.material-library-dialog .material-add-disclosure')
  if (await composer.getAttribute('open') === null) await composer.locator('summary').click()
  return composer
}

// 检查实际标题与操作区域，避免只比较 CSS 声明而漏过固定槽位中的遮挡。
async function expectDialogFits(page: Page, dialog: Locator) {
  const header = dialog.locator('.native-dialog-header')
  await expect.poll(() => header.evaluate(element => {
    const area = element.getBoundingClientRect()
    const title = element.querySelector('.native-dialog-title')!.getBoundingClientRect()
    return title.top >= area.top && title.bottom <= area.bottom
  })).toBe(true)
  const footer = dialog.locator('.native-dialog-footer')
  for (const button of await footer.getByRole('button').all()) {
    await expect(button).toBeInViewport()
    expect(await button.evaluate(element => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return rect.height >= parseFloat(style.lineHeight) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
    })).toBe(true)
  }
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
}

for (const width of [1440, 320]) {
  test(`material series keeps scalable fields and reachable preview actions at ${width}px`, async ({ context, page }, info) => {
    await page.setViewportSize({ width, height: 1000 })
    await mockFeedbackApp(context)
    const composer = await openComposer(page)
    const draft = composer.getByLabel('按行添加素材，每行一条')
    await draft.fill('保留手工素材')
    const trigger = composer.getByRole('button', { name: '生成序列…', exact: true })
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: '生成序列', exact: true })
    const start = dialog.getByLabel('起始数值', { exact: true })
    if (width === 1440 && !info.project.use.isMobile) {
      await expect(dialog.locator('.native-dialog-header')).toHaveCSS('height', '83px')
      await expect(start).toHaveCSS('height', '36px')
    }
    await page.evaluate(() => document.documentElement.style.fontSize = '32px')
    await expect.poll(() => start.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(await resolvedCssLength(page, '--apple-control-height'))
    await expectDialogFits(page, dialog)
    await start.fill('1')
    await dialog.getByLabel('结束数值（范围界限）', { exact: true }).fill('3')
    await dialog.getByRole('button', { name: '生成预览', exact: true }).click()
    await expect(dialog.getByLabel('序列预览内容')).toHaveValue('1\n2\n3')
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme)
      await expectDialogFits(page, dialog)
      await page.screenshot({ path: info.outputPath(`series-${theme}.png`) })
    }
    await dialog.getByRole('button', { name: '追加至输入框', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(draft).toHaveValue('保留手工素材\n1\n2\n3')
  })

  test(`smart separator keeps scalable controls and applies the preview at ${width}px`, async ({ context, page }, info) => {
    await page.setViewportSize({ width, height: 1000 })
    await mockFeedbackApp(context)
    const composer = await openComposer(page)
    await composer.getByRole('button', { name: '复杂素材', exact: true }).click()
    const input = composer.getByPlaceholder('输入任意格式、多行文本；这里的内容可以作为一条完整素材')
    await input.fill('第一段：观察与记录。'.repeat(12) + '\n\n' + '第二段：回顾与整理。'.repeat(12))
    const trigger = composer.getByRole('button', { name: '识别标题、编号、问答和空行后写入分隔符', exact: true })
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: '智能分隔预览', exact: true })
    await expect(dialog).toBeVisible()
    await page.evaluate(() => document.documentElement.style.fontSize = '32px')
    await expectDialogFits(page, dialog)
    const separator = dialog.getByLabel('分隔符', { exact: true })
    await expect.poll(() => separator.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(await resolvedCssLength(page, '--apple-control-height'))
    await dialog.getByLabel('拆分模式').selectOption('aggressive')
    await separator.fill('***')
    await expect(dialog.locator('.smart-separator-list article')).not.toHaveCount(0)
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme)
      await expectDialogFits(page, dialog)
      await page.screenshot({ path: info.outputPath(`separator-${theme}.png`) })
    }
    await dialog.getByRole('button', { name: '应用分隔', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(input).toHaveValue(/第一段：观察与记录。/)
    await expect(input).toHaveValue(/第二段：回顾与整理。/)
    await expect(input).toHaveValue(/\*\*\*/)
  })
}