import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const longName = '学习与资料整理中的较长分类名称'
const row = (page: Page, mobile = false) => page.locator(`.material-category-outline .category-outline-${mobile ? 'mobile-list' : 'tree'} [data-category-key="category:2"]`)

test('category tools reclaim idle space, open on one click and restore focus after dismissal', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  test.skip(!await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), 'hover controls require a fine pointer')
  await openCategories(page, { categoryNames: { 2: longName } })
  const category = row(page)
  await page.mouse.move(1, 1)
  await expect(category.locator('.category-outline-actions')).toBeHidden()
  // 原来透明工具仍占三枚按钮的宽度；静止阅读时计数应贴近行末。
  expect(await category.evaluate((element) => element.getBoundingClientRect().right - element.querySelector('.category-outline-meta')!.getBoundingClientRect().right)).toBeLessThan(24)
  await category.hover()
  const trigger = category.getByRole('button', { name: `管理分类 ${longName}`, exact: true })
  await trigger.click()
  const menu = page.getByRole('menu', { name: `${longName} 分类操作`, exact: true })
  await expect(menu).toBeVisible()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect(category).toHaveAttribute('aria-selected', 'false')
  if (process.env.CATEGORY_ORDERING_ARTIFACTS) await page.locator('.material-library-browser').screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/category-actions-desktop.png` })
  await page.mouse.move(1, 1)
  await page.keyboard.press('End')
  await expect(menu.getByRole('menuitem', { name: '删除分类', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(category).toHaveAttribute('draggable', 'true')
  await trigger.click()
  await trigger.click()
  await expect(menu).toHaveCount(0)
  await trigger.click()
  await page.getByRole('heading', { name: '素材库', exact: true }).click()
  await expect(menu).toHaveCount(0)
  await category.focus()
  await expect(trigger).toBeVisible()
})

test('narrow category rows reclaim hidden toolbar space without jumping on hover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page, { categoryNames: { 2: longName } })
  await page.getByRole('separator', { name: '调整分类栏宽度' }).press('Home')
  await page.mouse.move(1, 1)
  const category = row(page)
  const plainRow = page.locator('.material-category-outline [data-category-key="unclassified"]')
  const height = (await plainRow.boundingBox())!.height
  // 窄栏原来为不可见工具多留了一整行；闲置和悬停都应与普通目录等高。
  expect((await category.boundingBox())!.height).toBe(height)
  await category.hover()
  expect((await category.boundingBox())!.height).toBe(height)
  const trigger = category.getByRole('button', { name: `管理分类 ${longName}`, exact: true })
  await expect(trigger).toBeVisible()
  await expect(category).toHaveAttribute('draggable', 'true')
  await trigger.click()
  const menu = page.getByRole('menu', { name: `${longName} 分类操作`, exact: true })
  await menu.getByRole('menuitem', { name: '置顶分类', exact: true }).click()
  expect(state.pins.at(-1)).toEqual([2])
  await trigger.click()
  await menu.getByRole('menuitem', { name: '取消置顶', exact: true }).click()
  expect(state.pins.at(-1)).toEqual([])
  await trigger.click()
  await menu.getByRole('menuitem', { name: '重命名', exact: true }).click()
  const input = category.getByRole('textbox', { name: `重命名大类 ${longName}`, exact: true })
  await expect(input).toBeFocused()
  await expect(category.getByRole('button', { name: '保存大类名称', exact: true })).toBeInViewport()
  await input.press('Escape')
  expect((await category.boundingBox())!.height).toBe(height)
})

test('category menu actions preserve selection, editing space and pinned state', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page)
  const category = row(page)
  await category.hover()
  const trigger = category.getByRole('button', { name: '管理分类 学习', exact: true })
  const menu = page.getByRole('menu', { name: '学习 分类操作', exact: true })
  await trigger.click()
  await menu.getByRole('menuitem', { name: '重命名', exact: true }).click()
  const input = category.getByRole('textbox', { name: '重命名大类 学习', exact: true })
  await expect(input).toBeFocused()
  // 重命名点击只编辑文本，不能顺带切换右侧素材范围。
  await input.click()
  await expect(category).toHaveAttribute('aria-selected', 'false')
  await expect(category.getByRole('button', { name: '拖动排序 学习', exact: true })).toHaveCount(0)
  await input.press('Escape')
  await expect(input).toHaveCount(0)
  await category.hover()
  await trigger.click()
  await menu.getByRole('menuitem', { name: '置顶分类', exact: true }).click()
  await expect(category.getByRole('button', { name: '取消置顶分类 学习', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(category).toHaveAttribute('aria-selected', 'false')
  expect(state.pins.at(-1)).toEqual([2])
  await trigger.click()
  await expect(menu.getByRole('menuitem', { name: '上移', exact: true })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: '下移', exact: true })).toBeDisabled()
  await menu.getByRole('menuitem', { name: '移动到父分类…', exact: true }).click()
  await expect(category.getByRole('combobox', { name: '移动分类 学习 到父分类', exact: true })).toBeFocused()
  await expect(category.getByRole('button', { name: '拖动排序 学习', exact: true })).toHaveCount(0)
  await category.getByRole('button', { name: '取消移动', exact: true }).click()
  await expect(category).toHaveAttribute('draggable', 'true')
})

test('deep sidebar markers and controls fit the minimum width at large text sizes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page, { groups: [
    { id: 1, name: '父级素材库', categoryId: 108, contentMode: 'modules' },
    { id: 2, name: '名称较长的二级素材库', categoryId: 108, parentGroupId: 1 },
  ] })
  const categories = Array.from({ length: 9 }, (_, index) => ({
    ...state.data.categories[0], id: 100 + index, parentId: index === 0 ? 1 : 99 + index, name: `深层分类 ${index + 1}`,
  }))
  state.data.categories.push(...categories)
  const resizer = page.getByRole('separator', { name: '调整分类栏宽度' })
  await resizer.press('Home')
  await expect(resizer).toHaveAttribute('aria-valuenow', '220')
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((entry) => entry.startsWith('random-token-studio-material-category-outline-v1:library:'))!
    const preference = JSON.parse(localStorage.getItem(key)!)
    localStorage.setItem(key, JSON.stringify({ ...preference, collapsed: [] }))
  })
  await page.reload()
  const tree = page.getByRole('tree', { name: '分类与素材库', exact: true })
  await tree.locator('[data-category-key="library:1"]').press('ArrowRight')

  const deepestCategory = tree.locator('[data-category-key="category:108"]')
  const rowHeight = await deepestCategory.evaluate((row) => row.getBoundingClientRect().height)
  await deepestCategory.focus()
  expect(await deepestCategory.evaluate((row) => row.getBoundingClientRect().height)).toBe(rowHeight)
  for (const fontSize of [16, 32]) {
    await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}px` }, fontSize)
    for (const row of [deepestCategory, tree.locator('[data-category-key="library:1"]'), tree.locator('[data-category-key="library:2"]')]) {
      await expect.poll(() => row.evaluate((element) => {
        const name = element.querySelector('.category-outline-label')!
        const icon = element.querySelector('.category-outline-marker-icon')!.getBoundingClientRect()
        const bounds = element.getBoundingClientRect()
        const controls = element.querySelector('.category-outline-actions')
        return name.clientWidth >= 24 && icon.width > 0 && icon.left >= bounds.left && icon.right <= bounds.right
          && (!controls || controls.scrollWidth <= controls.clientWidth + 1)
      })).toBe(true)
    }
  }
})

test.describe('touch category tools', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  test('long category names keep a separate, reachable touch toolbar', async ({ page }) => {
    await openCategories(page, { categoryNames: { 2: longName } })
    const category = row(page, true)
    const select = category.getByRole('button', { name: new RegExp(longName) }).filter({ has: page.locator('.category-outline-copy') })
    const tools = category.locator('.category-outline-actions')
    await category.scrollIntoViewIfNeeded()
    expect((await tools.boundingBox())!.y).toBeGreaterThanOrEqual((await select.boundingBox())!.y + (await select.boundingBox())!.height)
    for (const button of await tools.getByRole('button').all()) {
      const box = (await button.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    }
    await category.getByRole('button', { name: `管理分类 ${longName}`, exact: true }).tap()
    const menu = page.getByRole('menu', { name: `${longName} 分类操作`, exact: true })
    await expect(menu).toBeVisible()
    if (process.env.CATEGORY_ORDERING_ARTIFACTS) await page.screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/category-actions-mobile.png` })
    await menu.getByRole('menuitem', { name: '置顶分类', exact: true }).tap()
    await expect(category.getByRole('button', { name: `取消置顶分类 ${longName}`, exact: true })).toHaveAttribute('aria-pressed', 'true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  })
})