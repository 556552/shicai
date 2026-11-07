import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const groups = [
  ...Array.from({ length: 28 }, (_, index) => ({ id: 100 + index, name: `前置素材库 ${index + 1}`, categoryId: 1 })),
  { id: 10, name: '连续浏览父库', categoryId: 1, contentMode: 'modules' as const, moduleCount: 1 },
  { id: 11, name: '连续浏览子库', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const },
]
const parentSelector = '.material-category-outline .category-outline-tree [data-category-key="library:10"]'

test('cold parent-library navigation keeps the complete catalog until its module is ready', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  let release!: () => void
  let requested!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  const request = new Promise<void>((resolve) => { requested = resolve })
  await page.route(/\/MaterialHierarchyWorkspace(?:\.tsx(?:\?.*)?|-[^/]+\.js)$/, async (route) => {
    requested()
    await pending
    await route.continue()
  })
  await openCategories(page, { groups })
  await page.locator('.material-category-outline [data-category-key="category:1"]').press('ArrowRight')
  await page.locator(parentSelector).locator('.category-outline-label').click()
  await request
  try {
    await expect(page.locator('.material-category-sidebar')).toBeVisible()
    await expect(page.locator('.workspace-page-header h1')).toHaveText('素材库')
    await expect(page.getByText('正在加载素材库结构…')).toHaveCount(0)
  } finally { release() }
  await expect(page.getByRole('heading', { name: '连续浏览父库', exact: true })).toBeVisible()
})

test('category and parent-library navigation retain list geometry and the directory scroll position', async ({ page }) => {
  for (const width of [1100, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    // 窄窗口检查多行头部；宽窗口检查目录独立滚动，两者都使用真实点击进入父库。
    await openCategories(page, { groups: width === 1100 ? groups.slice(-2) : groups })
    const category = page.locator('.material-category-outline [data-category-key="category:1"]')
    const toolbar = page.getByRole('group', { name: '素材库显示与排序', exact: true })
    const toolbarTop = (await toolbar.boundingBox())!.y
    await category.locator('.category-outline-label').click()
    expect(Math.abs((await toolbar.boundingBox())!.y - toolbarTop)).toBeLessThanOrEqual(1)
    await category.press('ArrowRight')
    const parent = page.locator(parentSelector)
    await parent.scrollIntoViewIfNeeded()
    const sidebar = page.locator('.material-category-list')
    const before = await sidebar.evaluate((node) => ({ scrollTop: node.scrollTop, top: node.getBoundingClientRect().top }))
    if (width === 1440) expect(before.scrollTop).toBeGreaterThan(0)
    await parent.locator('.category-outline-label').click()
    await expect(page.getByRole('heading', { name: '连续浏览父库', exact: true })).toBeVisible()
    const after = await sidebar.evaluate((node) => ({ scrollTop: node.scrollTop, top: node.getBoundingClientRect().top }))
    expect(Math.abs(after.scrollTop - before.scrollTop)).toBeLessThanOrEqual(1)
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1)
    await expect(parent).toBeInViewport()
  }
})

test('a newer catalog selection cancels a parent-library transition that is still loading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const selection of ['学习', '全部素材库']) {
    let release!: () => void
    let requested!: (url: string) => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    const request = new Promise<string>((resolve) => { requested = resolve })
    await page.route(/\/MaterialHierarchyWorkspace(?:\.tsx(?:\?.*)?|-[^/]+\.js)$/, async (route) => {
      requested(route.request().url())
      await pending
      await route.continue()
    })
    await openCategories(page, { groups: groups.slice(-2) })
    await page.locator('.material-category-outline [data-category-key="category:1"]').press('ArrowRight')
    await page.locator(parentSelector).locator('.category-outline-label').click()
    const moduleUrl = await request
    try {
      if (selection === '学习') await page.locator('.material-category-outline [data-category-key="category:2"] .category-outline-label').click()
      else await page.getByRole('button', { name: /^全部素材库/ }).click()
    } finally { release() }
    // 等模块及其依赖完成求值、React 有机会重试，避免在旧跳转发生前过早断言成功。
    await page.evaluate(async (url) => {
      await import(/* @vite-ignore */ url)
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    }, moduleUrl)
    await expect(page.getByLabel('素材库结构管理', { exact: true })).toHaveCount(0)
    await expect(page.locator('.material-category-scope-bar strong')).toHaveText(selection)
  }
})