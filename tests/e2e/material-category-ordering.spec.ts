import { expect, test, type Locator, type Page } from '@playwright/test'

import { openCategories } from './material-category-fixture'

function row(page: Page, id: number, mobile = false) {
  return page.locator(`.material-category-outline .category-outline-${mobile ? 'mobile-list' : 'tree'} [data-category-key="category:${id}"]`)
}

async function expectRoots(page: Page, names: string[], mobile = false) {
  const rows = page.locator(mobile
    ? '.material-category-outline .category-outline-mobile-row[data-category-key^="category:"]'
    : '.material-category-outline [role="treeitem"][aria-level="1"][data-category-key^="category:"]')
  await expect(rows.locator('.category-outline-label')).toHaveText(names)
}

async function drag(source: Locator, target: Locator, after = false) {
  const box = await target.boundingBox()
  await source.dragTo(target, { sourcePosition: { x: 70, y: 12 }, targetPosition: { x: 70, y: after ? box!.height - 3 : 3 } })
}

test('category drag reorders both directions and survives reload without changing the hierarchy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page)
  // 最窄目录不再显示独立拖动手柄，整行拖动仍须完整可用。
  await page.getByRole('separator', { name: '调整分类栏宽度' }).press('Home')
  await drag(row(page, 4), row(page, 1))
  await expectRoots(page, ['归档', '工作', '学习', '生活'])
  expect(state.moves.at(-1)).toMatchObject({ id: 4, parentId: null, beforeCategoryId: 1 })
  await drag(row(page, 4), row(page, 3), true)
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  expect(state.moves.at(-1)).toMatchObject({ id: 4, parentId: null, beforeCategoryId: null })
  await page.getByRole('button', { name: '展开 工作', exact: true }).click()
  // 初始数据源切换后的首次展开也必须正确落盘，不能只更新当前画面。
  await expect.poll(() => page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.startsWith('random-token-studio-material-category-outline-v1:library:'))
    .map(([, value]) => JSON.parse(value) as { collapsed: unknown })))
    .toEqual([expect.objectContaining({ collapsed: [] })])
  await drag(row(page, 12), row(page, 11))
  expect(state.moves.at(-1)).toMatchObject({ id: 12, parentId: 1, beforeCategoryId: 11 })
  const subcategoryLabels = page.locator('.material-category-outline [role="treeitem"][aria-level="2"][data-category-key^="category:"] .category-outline-label')
  await expect(subcategoryLabels).toHaveText(['项目乙', '项目甲'])
  await drag(row(page, 11), row(page, 2))
  expect(state.moves).toHaveLength(3)
  await page.reload()
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  await expect(subcategoryLabels).toHaveText(['项目乙', '项目甲'])
})

test('pins persist, preserve sibling boundaries and can be removed without losing the saved order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page)
  await row(page, 3).hover()
  await row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true }).click()
  await expectRoots(page, ['生活', '工作', '学习', '归档'])
  expect(state.pins.at(-1)).toEqual([3])
  await drag(row(page, 2), row(page, 3))
  expect(state.moves).toHaveLength(0)
  await page.reload()
  await expectRoots(page, ['生活', '工作', '学习', '归档'])
  if (process.env.CATEGORY_ORDERING_ARTIFACTS) {
    await row(page, 3).hover()
    await page.locator('.material-library-browser').screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/category-ordering-desktop.png` })
  }
  await row(page, 3).hover()
  await row(page, 3).getByRole('button', { name: '取消置顶分类 生活', exact: true }).click()
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  expect(state.pins.at(-1)).toEqual([])
  await row(page, 2).focus()
  await row(page, 2).press('Alt+ArrowUp')
  await expectRoots(page, ['学习', '工作', '生活', '归档'])
})

test('failed category writes leave the visible order and pin state unchanged and permit retry', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page)
  state.failNextMove = true
  await drag(row(page, 4), row(page, 1))
  await expect.poll(() => state.moves.length).toBe(1)
  await expectRoots(page, ['工作', '学习', '生活', '归档'])
  await expect(page.getByText('分类排序保存失败，请重试', { exact: true }).first()).toBeVisible()
  await drag(row(page, 4), row(page, 1))
  await expectRoots(page, ['归档', '工作', '学习', '生活'])
  state.failNextPin = true
  await row(page, 3).hover()
  await row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true }).click()
  await expect(page.getByText('分类置顶保存失败，请重试', { exact: true }).first()).toBeVisible()
  await expectRoots(page, ['归档', '工作', '学习', '生活'])
  await expect(row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true })).toBeEnabled()
  await row(page, 3).getByRole('button', { name: '置顶分类 生活', exact: true }).click()
  await expectRoots(page, ['生活', '归档', '工作', '学习'])
})

test.describe('touch category ordering', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('the touch handle reorders on mobile while pin actions remain accessible', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '真实触摸拖动通过 Chromium CDP 派发')
    const state = await openCategories(page)
    const handle = row(page, 2, true).getByRole('button', { name: '拖动排序 学习', exact: true })
    const target = row(page, 1, true)
    async function positionTouchDrag() {
      await target.evaluate((element) => {
        const list = element.closest('.material-category-list')!
        list.scrollTop += element.getBoundingClientRect().top - list.getBoundingClientRect().top
      })
      await handle.evaluate((element) => {
        const list = element.closest('.material-category-list')!
        list.scrollTop += Math.max(0, element.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom + 2)
      })
      await expect(handle).toBeInViewport({ ratio: 1 })
      const from = (await handle.boundingBox())!
      return { x: from.x + from.width / 2, y: from.y + from.height / 2 }
    }
    const session = await page.context().newCDPSession(page)
    // 使用可信触摸事件，验证 pointer capture 与 touch-action，而非直接调用业务回调。
    const first = await positionTouchDrag()
    const initialScroll = await target.evaluate(element => element.closest('.material-category-list')!.scrollTop)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first] })
    const heldScroll = await target.evaluate(async (element) => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return element.closest('.material-category-list')!.scrollTop
    })
    expect(heldScroll).toBe(initialScroll)
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: first.x, y: first.y - 12 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
    await expect(row(page, 2, true)).not.toHaveAttribute('data-dragging', 'true')
    expect(state.moves).toHaveLength(0)
    const retry = await positionTouchDrag()
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [retry] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: retry.x, y: retry.y - 12 }] })
    // 拖动可能滚动列表，移动后按实时位置落在目标行的上半区。
    const to = (await target.boundingBox())!
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x + 70, y: to.y + to.height / 2 - 2 }] })
    await expect(target).toHaveAttribute('data-drop-position', 'before')
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
    await expectRoots(page, ['学习', '工作', '生活', '归档'], true)
    expect(state.moves.at(-1)).toMatchObject({ id: 2, parentId: null, beforeCategoryId: 1 })
    await row(page, 4, true).getByRole('button', { name: '置顶分类 归档', exact: true }).tap()
    await expectRoots(page, ['归档', '学习', '工作', '生活'], true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    if (process.env.CATEGORY_ORDERING_ARTIFACTS) await page.screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/category-ordering-mobile.png` })
  })
})