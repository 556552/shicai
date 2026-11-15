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
    if (selection === '全部素材库') await expect(page.getByRole('button', { name: /^全部素材库/ })).toHaveAttribute('aria-current', 'page')
    else await expect(page.locator('.material-category-scope-bar strong')).toHaveText(selection)
  }
})

test('parent-library roundtrips restore the catalog reading position before paint on desktop and mobile', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: isMobile ? 844 : 1000 })
  await openCategories(page, { groups })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const parent = page.locator('.material-library-grid [data-material-group-id="10"] .material-library-card-main')
  await parent.scrollIntoViewIfNeeded()
  const scroller = page.locator(isMobile ? '.workspace' : '.material-library-grid')
  const before = await scroller.evaluate((node) => node.scrollTop)
  expect(before).toBeGreaterThan(0)
  await parent.click()
  await expect(page.getByRole('heading', { name: '连续浏览父库', exact: true })).toBeVisible()
  if (isMobile) {
    // 手机由外层工作区滚动，父库不继承桌面为多排按钮保留的空白。
    expect.soft(await page.locator('.workspace-page-header').evaluate((node) => (node as HTMLElement).style.minHeight)).toBe('')
    expect.soft(await scroller.evaluate((node) => node.scrollTop)).toBe(0)
  }
  await page.evaluate((mobile) => {
    const samples: Array<{ top: number; maximum: number }> = []
    ;(window as unknown as { navigationScrollSamples: Array<{ top: number; maximum: number }> }).navigationScrollSamples = samples
    let frames = 0
    const sample = () => {
      const returned = document.querySelector('.workspace-page-header h1')?.textContent === '素材库'
      const node = document.querySelector(mobile ? '.workspace' : '.material-library-grid')
      if (returned && node) samples.push({ top: node.scrollTop, maximum: node.scrollHeight - node.clientHeight })
      if (++frames < 90) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }, isMobile)
  await page.getByRole('button', { name: '返回库列表', exact: true }).click()
  await expect(page.getByRole('heading', { name: '素材库', exact: true })).toBeVisible()
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const samples = await page.evaluate(() => (window as unknown as { navigationScrollSamples: Array<{ top: number; maximum: number }> }).navigationScrollSamples)
  expect(samples.length).toBeGreaterThan(0)
  // 上层工具行更紧凑时允许浏览器钳制到新底部，第一帧就应到达可恢复的位置。
  expect(samples.every(({ top, maximum }) => Math.abs(top - Math.min(before, maximum)) <= 1), JSON.stringify({ before, samples })).toBe(true)
  const after = await scroller.evaluate((node) => ({ top: node.scrollTop, maximum: node.scrollHeight - node.clientHeight }))
  expect(Math.abs(after.top - Math.min(before, after.maximum))).toBeLessThanOrEqual(1)
})