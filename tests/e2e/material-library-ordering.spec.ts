import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { selectLibraryGenerationNavigationScope } from './generation-navigation-scope'

const card = (page: Page, id: number) => page.locator(`.material-library-card[data-material-group-id="${id}"]`)
const cardNames = (page: Page) => page.locator('.material-library-card .material-library-card-title-line > strong')

async function dragHandle(page: Page, handle: Locator, target: Locator, grid = false, accepted = true) {
  await handle.scrollIntoViewIfNeeded()
  const from = (await handle.boundingBox())!
  const to = (await target.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + (grid ? to.width / 4 : to.width / 2), to.y + to.height / 4, { steps: 8 })
  if (accepted) {
    await expect(target).toHaveAttribute('data-reorder-edge', /top|left/)
    // 实际 hover/selected 样式不能盖住插入线。
    await expect.poll(() => target.evaluate((element) => getComputedStyle(element).boxShadow)).toContain('inset')
  }
  await page.mouse.up()
}

test('generation source uses the same pinned categories and library order as the material workspace', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openCategories(page, { multipleGroups: true, settings: { pinnedMaterialGroupIds: [2], materialGroupOrderIds: [3, 1] } })
  await expect(cardNames(page)).toHaveText(['乙库', '丙库', '甲库', '跨分类库'])
  const category = page.locator('.material-category-outline .category-outline-tree [data-category-key="category:3"]')
  await category.hover()
  await category.getByRole('button', { name: '置顶分类 生活', exact: true }).click()
  await page.locator('.module-nav-generator').click()
  const dialog = await selectLibraryGenerationNavigationScope(page)
  await expect(dialog.locator('.generator-source-group strong')).toHaveText(['乙库 ', '丙库', '甲库', '跨分类库'])
  await expect(dialog.locator('.generator-source-group').first().getByLabel('已置顶', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  await expect(dialog.locator('[role="treeitem"][aria-level="1"] .category-outline-label')).toHaveText(['生活', '工作', '学习', '归档'])
  await expect(dialog.locator('.category-outline-tree [data-category-key="category:3"]').getByLabel('已置顶', { exact: true })).toBeVisible()
  if (process.env.CATEGORY_ORDERING_ARTIFACTS) await dialog.screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/generator-pinned-source.png` })
})

test('library cards show pins and save same-category dragging while failed writes preserve the order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page, { multipleGroups: true })
  const handle = card(page, 3).getByRole('button', { name: '拖动排序 素材库 丙库', exact: true })
  state.failNextSettings = true
  await dragHandle(page, handle, card(page, 1), true)
  await expect(page.getByText('素材库顺序保存失败，请重试', { exact: true }).first()).toBeVisible()
  await expect(cardNames(page)).toHaveText(['甲库', '乙库', '丙库', '跨分类库'])
  // 桌面可直接拖卡片正文，不能在松手时误打开素材库。
  await card(page, 3).locator('.material-library-card-main').dragTo(card(page, 1), { targetPosition: { x: 24, y: 24 } })
  await expect(page.locator('.material-library-dialog')).toHaveCount(0)
  await expect(cardNames(page)).toHaveText(['丙库', '甲库', '乙库', '跨分类库'])
  expect(state.settingsWrites.at(-1)).toMatchObject({ materialGroupOrderIds: [3, 1, 2, 4] })
  const savedWrites = state.settingsWrites.length
  await dragHandle(page, card(page, 4).getByRole('button', { name: '拖动排序 素材库 跨分类库', exact: true }), card(page, 1), true, false)
  expect(state.settingsWrites).toHaveLength(savedWrites)
  await card(page, 2).getByRole('button', { name: '置顶素材库 乙库', exact: true }).click()
  await expect(card(page, 2)).toHaveAttribute('data-pinned', 'true')
  await expect(card(page, 2).getByRole('button', { name: '取消置顶素材库 乙库', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(card(page, 2).getByRole('button', { name: '取消置顶素材库 乙库', exact: true })).toHaveClass(/\bactive\b/)
  await expect(cardNames(page)).toHaveText(['乙库', '丙库', '甲库', '跨分类库'])
  if (process.env.CATEGORY_ORDERING_ARTIFACTS) await page.locator('.material-library-grid').screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/library-pinned-cards.png` })
  await page.reload()
  await expect(cardNames(page)).toHaveText(['乙库', '丙库', '甲库', '跨分类库'])
  await card(page, 2).getByRole('button', { name: '取消置顶素材库 乙库', exact: true }).click()
  await expect(cardNames(page)).toHaveText(['丙库', '甲库', '乙库', '跨分类库'])
})

test('global pinned shortcuts can reorder across categories and keep the saved order after reload', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page, { multipleGroups: true, settings: { pinnedMaterialGroupIds: [1, 2, 4] } })
  const openPinsButton = page.getByRole('button', { name: '最近搜索与索引', exact: true })
  const openPins = () => openPinsButton.click()
  // 暂停回包以覆盖真实保存中的禁用阶段，不能依赖本机快响应恰好合并状态更新。
  let completeSave!: () => void
  const pendingSave = new Promise<void>((resolve) => { completeSave = resolve })
  await page.route('**/api/save_app_settings', async (route) => { await pendingSave; await route.fallback() })
  await openPins()
  const pins = page.getByRole('group', { name: '置顶', exact: true })
  const handle = pins.getByRole('button', { name: '拖动排序 置顶素材库 跨分类库', exact: true })
  await dragHandle(page, handle, pins.locator('.pinned-open-row').first())
  try {
    await expect(handle).toBeDisabled()
    await expect(pins).toBeVisible()
    if (browserName === 'webkit') await expect(openPinsButton).toBeFocused()
  } finally {
    completeSave()
  }
  await expect(pins.locator('.recent-open-row strong')).toHaveText(['跨分类库', '甲库', '乙库'])
  expect(state.settingsWrites.at(-1)).toMatchObject({ pinnedMaterialGroupIds: [4, 1, 2] })
  await openPinsButton.focus()
  await page.keyboard.press('Shift+Tab')
  await expect(pins).toHaveCount(0)
  await openPins()
  await page.getByRole('searchbox', { name: '全局搜索', exact: true }).click()
  await expect(pins).toHaveCount(0)
  await openPins()
  if (process.env.CATEGORY_ORDERING_ARTIFACTS) await pins.screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/library-pinned-shortcuts.png` })
  await page.reload()
  await openPins()
  await expect(pins.locator('.recent-open-row strong')).toHaveText(['跨分类库', '甲库', '乙库'])
  await page.keyboard.press('Escape')
  await expect(cardNames(page)).toHaveText(['跨分类库', '甲库', '乙库', '丙库'])
})

test.describe('touch navigation order', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('navigation touch dragging persists and restores the default order', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '真实触摸拖动通过 Chromium CDP 派发')
    await openCategories(page)
    const openOrder = async () => {
      await page.locator('.mobile-nav').getByRole('button', { name: '更多', exact: true }).click()
      await page.getByRole('dialog', { name: '更多', exact: true }).getByRole('button', { name: /^设置/ }).click()
      const dialog = page.getByRole('dialog', { name: '系统设置', exact: true })
      await dialog.getByRole('combobox', { name: '基础设置分区', exact: true }).selectOption('access')
      return dialog
    }
    const dialog = await openOrder()
    const rows = dialog.locator('.workspace-order-row')
    const initial = await rows.locator('strong').allTextContents()
    const handle = rows.nth(1).getByRole('button', { name: /^拖动排序 / })
    await handle.scrollIntoViewIfNeeded()
    const from = (await handle.boundingBox())!
    const to = (await rows.first().boundingBox())!
    const session = await page.context().newCDPSession(page)
    const x = from.x + from.width / 2
    const y = from.y + from.height / 2
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 12 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x + to.width / 2, y: to.y + to.height / 4 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
    await expect(rows.locator('strong')).toHaveText([initial[1], initial[0], ...initial.slice(2)])
    await page.reload()
    await openOrder()
    await expect(rows.locator('strong')).toHaveText([initial[1], initial[0], ...initial.slice(2)])
    await dialog.getByRole('button', { name: '恢复默认顺序', exact: true }).click()
    await expect(rows.locator('strong')).toHaveText(initial)
    if (process.env.CATEGORY_ORDERING_ARTIFACTS) await dialog.screenshot({ path: `${process.env.CATEGORY_ORDERING_ARTIFACTS}/navigation-touch-order.png` })
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('random-token-studio:workspace-module-order:v1') ?? '[]'))).toEqual(['generator', 'materials', 'history', 'memory', 'exam', 'competition', 'knowledge', 'bazi'])
  })
})
