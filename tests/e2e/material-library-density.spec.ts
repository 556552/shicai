import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

for (const [count, width, fontSize] of [[1, 1440, 16], [2, 1440, 16], [5, 320, 32]]) {
  test(`mixed library uses available space with ${count} children at ${width}px and ${fontSize}px text`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await openCategories(page, { settings: { theme: 'light' }, groups: [
      { id: 1, name: '混合父库', categoryId: 1, contentMode: 'mixed', itemCount: 104, moduleCount: count },
      ...Array.from({ length: count }, (_, index) => ({ id: index + 2, name: `子素材库 ${index + 1}`, categoryId: 1, parentGroupId: 1, contentMode: 'direct' as const, itemCount: 0, enabledCount: 0 })),
    ] })
    await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
    const dialog = page.getByRole('dialog', { name: '素材库内容', exact: true })
    const composer = dialog.locator('.material-add-disclosure')
    await composer.locator('summary').click()
    await page.evaluate(size => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    const grid = dialog.getByRole('group', { name: '本库的子素材库', exact: true })
    const cards = grid.locator('.material-library-card')
    await expect(cards).toHaveCount(count)
    if (width > 1024) {
      const gridBox = (await grid.boundingBox())!
      const last = (await cards.last().boundingBox())!
      // 少量子库填满当前行，操作与名称同行；不保留空网格列或独立按钮行。
      expect.soft(last.x + last.width).toBeGreaterThanOrEqual(gridBox.x + gridBox.width - 2)
      expect.soft(last.height).toBeLessThanOrEqual(80)
      const textarea = (await composer.locator('textarea').boundingBox())!
      const toolbar = (await composer.locator('.toolbar.split').boundingBox())!
      expect.soft(toolbar.y - textarea.y - textarea.height).toBeLessThanOrEqual(16)
      expect.soft(await composer.locator('.bulk-area').evaluate(element => parseFloat(getComputedStyle(element).paddingBottom))).toBeLessThanOrEqual(12)
    }
    await page.screenshot({ path: info.outputPath('library-density.png') })
    // 紧凑布局仍保留最后一个子库及全部录入操作，窄屏大字不能横向裁切。
    await cards.last().getByRole('button', { name: /^打开素材库/ }).scrollIntoViewIfNeeded()
    await expect(cards.last().getByRole('button', { name: /^打开素材库/ })).toBeInViewport()
    for (const name of ['生成序列…', '导入中心', '保存素材']) {
      const action = composer.getByRole('button', { name, exact: true })
      await action.scrollIntoViewIfNeeded()
      await expect(action).toBeInViewport()
    }
    expect(await dialog.locator('.material-library-dialog-body').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await composer.getByRole('textbox', { name: '按行添加素材，每行一条' }).fill('待保存素材')
    await expect(composer.getByRole('button', { name: '保存素材', exact: true })).toBeEnabled()
  })
}