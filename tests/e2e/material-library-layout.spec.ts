import { expect, test, type Locator } from '@playwright/test'
import { openCategories } from './material-category-fixture'

/** 检查真实可见边界，避免 overflow:hidden 把说明或编辑操作裁掉后仍被判为 visible。 */
async function expectCardContentFits(card: Locator) {
  await expect.poll(() => card.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return [...element.querySelectorAll('.material-library-card-main, .material-library-card-actions, textarea')]
      .filter((child) => {
        const rect = child.getBoundingClientRect()
        return rect.top < bounds.top || rect.bottom > bounds.bottom || rect.left < bounds.left || rect.right > bounds.right
      })
      .map((child) => child.tagName === 'TEXTAREA' ? 'textarea' : child.className)
  })).toEqual([])
}

test('desktop library rows fit descriptions and editors when many libraries share a fixed height catalog', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await openCategories(page, {
    groups: Array.from({ length: 80 }, (_, index) => ({
      id: index + 1,
      name: `素材库${index + 1}的较长名称`,
      categoryId: 1,
      description: '素材库说明应完整显示在当前行内，不能被下一行覆盖',
      itemCount: 2,
      sizeBytes: 2048,
    })),
  })
  const card = page.locator('[data-material-group-id="1"]')
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  await expectCardContentFits(card)
  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  await card.getByRole('button', { name: '重命名', exact: true }).click()
  await expect(card.locator('textarea')).toBeVisible()
  await expectCardContentFits(card)
  await page.getByRole('radio', { name: '卡片', exact: true }).click()
  await expectCardContentFits(card)
  await card.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '退出整理', exact: true }).click()
  await expectCardContentFits(card)
})

test('narrow desktop list keeps the current library name and actions visible', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 })
  await openCategories(page, { groups: [{ id: 1, name: '需要保留名称的当前素材库', categoryId: 1, itemCount: 2, description: '窄目录仍应显示名称', sizeBytes: 2048 }] })
  await page.getByRole('radio', { name: '列表', exact: true }).click()
  const card = page.locator('[data-material-group-id="1"]')
  await expect.poll(() => card.locator('.material-library-card-title-line strong').evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(0)
  await expectCardContentFits(card)
  await card.getByRole('button', { name: '置顶素材库 需要保留名称的当前素材库', exact: true }).click()
  await expect(card).toHaveAttribute('data-pinned', 'true')
  await page.getByRole('button', { name: '整理素材库', exact: true }).click()
  await card.getByRole('button', { name: '重命名', exact: true }).click()
  await expectCardContentFits(card)
  await card.getByRole('button', { name: '取消', exact: true }).click()
})