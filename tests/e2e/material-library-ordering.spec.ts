import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { selectLibraryGenerationNavigationScope } from './generation-navigation-scope'

const card = (scope: Page | Locator, id: number) => scope.locator(`.material-library-card[data-material-group-id="${id}"]`)
const cardNames = (scope: Page | Locator) => scope.locator('.material-library-card .material-library-card-title-line > strong')
const structure = (page: Page) => page.getByLabel('素材库结构管理', { exact: true })
const outline = (scope: Page | Locator) => scope.locator('.material-category-outline .category-outline-tree')
const outlineRow = (scope: Page | Locator, key: string) => outline(scope).locator(`[data-category-key="${key}"]`)
const reorderHandle = (scope: Page | Locator, name: string) => scope.getByRole('button', { name: `拖动排序 素材库 ${name}`, exact: true })
const hierarchyGroups = [
  { id: 1, name: '分类普通库甲', categoryId: 1 },
  { id: 2, name: '分类普通库乙', categoryId: 1 },
  { id: 3, name: '子分类普通库', categoryId: 11 },
  { id: 10, name: '课程父库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 4, availableModuleCount: 4, aggregateItemCount: 4, aggregateEnabledCount: 4 },
  { id: 11, name: '课程模块甲', categoryId: 1, parentGroupId: 10 },
  { id: 12, name: '课程模块乙', categoryId: 1, parentGroupId: 10 },
  { id: 13, name: '课程模块丙', categoryId: 1, parentGroupId: 10, description: '顺序演练' },
  { id: 14, name: '课程模块丁', categoryId: 1, parentGroupId: 10, description: '顺序演练' },
  { id: 20, name: '另一父库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 2, aggregateEnabledCount: 2 },
  { id: 21, name: '另一模块甲', categoryId: 1, parentGroupId: 20 },
  { id: 22, name: '另一模块乙', categoryId: 1, parentGroupId: 20 },
]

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
  } else await expect(target).not.toHaveAttribute('data-reorder-edge', /./)
  await page.mouse.up()
}

async function touchDragHandle(page: Page, handle: Locator, target: Locator) {
  await handle.scrollIntoViewIfNeeded()
  const from = (await handle.boundingBox())!
  const to = (await target.boundingBox())!
  const session = await page.context().newCDPSession(page)
  const x = from.x + from.width / 2
  const y = from.y + from.height / 2
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 12 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x + to.width / 2, y: to.y + to.height / 4 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await session.detach()
  }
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
  await expect(dialog.getByRole('tree', { name: '生成范围目录', exact: true }).locator('[role="treeitem"][aria-level="1"] .category-outline-label')).toHaveText(['未分类', '生活', '工作', '学习', '归档'])
  await expect(dialog.locator('[data-category-key="category:3"]').getByLabel('已置顶', { exact: true })).toBeVisible()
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

test('classification and parent library ordering share manual order while keeping sibling scopes separate', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await openCategories(page, { groups: hierarchyGroups, settings: { pinnedMaterialGroupIds: [11, 12] } })
  const workspace = structure(page)
  const names = cardNames(workspace)
  const moduleOutlineNames = outline(workspace).locator('.category-outline-label').filter({ hasText: /^课程模块[甲乙丙丁]$/ })
  await outlineRow(page, 'category:1').locator('.category-outline-label').click()
  await page.getByRole('button', { name: '素材库与模块管理', exact: true }).click()
  await expect(names).toHaveText(['分类普通库甲', '分类普通库乙', '子分类普通库', '课程父库', '另一父库'])
  await card(workspace, 2).locator('.material-library-card-main').dragTo(card(workspace, 1), { targetPosition: { x: 24, y: 24 } })
  await expect(names).toHaveText(['分类普通库乙', '分类普通库甲', '子分类普通库', '课程父库', '另一父库'])
  await expect(page.locator('.material-library-dialog')).toHaveCount(0)
  expect(state.settingsWrites.at(-1)?.materialGroupOrderIds).toEqual([2, 1, 3, 10, 11, 12, 13, 14, 20, 21, 22])
  const writesAfterRoot = state.settingsWrites.length
  await dragHandle(page, reorderHandle(workspace, '子分类普通库'), card(workspace, 1), true, false)
  expect(state.settingsWrites).toHaveLength(writesAfterRoot)

  const openParent = (name: string) => workspace.getByRole('button', { name: `打开素材库 ${name}`, exact: true }).click()
  const returnToLibraries = () => workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await openParent('课程父库')
  await workspace.getByRole('radio', { name: '列表', exact: true }).click()
  await expect(names).toHaveText(['课程模块甲', '课程模块乙', '课程模块丙', '课程模块丁'])
  await workspace.getByRole('searchbox', { name: '查找素材库', exact: true }).fill('顺序演练')
  await expect(names).toHaveText(['课程模块丙', '课程模块丁'])
  await dragHandle(page, reorderHandle(workspace, '课程模块丁'), card(workspace, 13))
  await expect(names).toHaveText(['课程模块丁', '课程模块丙'])
  expect(state.settingsWrites.at(-1)?.materialGroupOrderIds).toEqual([2, 1, 3, 10, 11, 12, 14, 13, 20, 21, 22])
  await workspace.getByRole('button', { name: '清除搜索', exact: true }).click()
  await reorderHandle(workspace, '课程模块乙').press('Alt+ArrowUp')
  const savedModules = ['课程模块乙', '课程模块甲', '课程模块丁', '课程模块丙']
  await expect(names).toHaveText(savedModules)
  expect(state.settingsWrites.at(-1)?.pinnedMaterialGroupIds).toEqual([12, 11])
  const writesAfterModules = state.settingsWrites.length
  await dragHandle(page, reorderHandle(workspace, '课程模块丙'), card(workspace, 11), false, false)
  expect(state.settingsWrites).toHaveLength(writesAfterModules)

  const moduleRow = outlineRow(workspace, 'library:13')
  const moduleHandle = moduleRow.getByRole('button', { name: '拖动排序 课程模块丙', exact: true })
  await moduleRow.hover()
  await dragHandle(page, moduleHandle, outlineRow(workspace, 'library:14'))
  const savedFromOutline = ['课程模块乙', '课程模块甲', '课程模块丙', '课程模块丁']
  await expect(names).toHaveText(savedFromOutline)
  await expect(moduleOutlineNames).toHaveText(savedFromOutline)
  expect(state.settingsWrites.at(-1)?.materialGroupOrderIds).toEqual([2, 1, 3, 10, 11, 12, 13, 14, 20, 21, 22])

  const writesAfterOutline = state.settingsWrites.length
  await moduleRow.hover()
  await dragHandle(page, moduleHandle, outlineRow(workspace, 'library:11'), false, false)
  const otherParent = outlineRow(workspace, 'library:20')
  await otherParent.getByRole('button', { name: '展开 另一父库', exact: true }).click()
  await moduleRow.hover()
  await dragHandle(page, moduleHandle, outlineRow(workspace, 'library:21'), false, false)
  expect(state.settingsWrites).toHaveLength(writesAfterOutline)

  const sort = workspace.getByRole('combobox', { name: '素材库排序', exact: true })
  await sort.selectOption('name-asc')
  const byName = ['课程模块甲', '课程模块乙', '课程模块丙', '课程模块丁']
  await expect(names).toHaveText(byName)
  await expect(moduleOutlineNames).toHaveText(byName)
  await expect(workspace.getByRole('button', { name: /^拖动排序 素材库 / })).toHaveCount(0)
  await expect(moduleHandle).toHaveCount(0)
  const category = outlineRow(workspace, 'category:1')
  await category.hover()
  await expect(category.getByRole('button', { name: '拖动排序 工作', exact: true })).toBeVisible()
  await sort.selectOption('manual')
  await expect(names).toHaveText(savedFromOutline)
  await workspace.getByRole('button', { name: '迁入素材库', exact: true }).click()
  await expect(moduleHandle).toHaveCount(0)
  await expect(reorderHandle(workspace, '课程模块丙')).toBeDisabled()
  await category.hover()
  await expect(category.getByRole('button', { name: '拖动排序 工作', exact: true })).toBeEnabled()
  await workspace.getByRole('group', { name: '迁入素材库', exact: true }).getByRole('button', { name: '取消', exact: true }).click()
  await moduleRow.hover()
  await expect(moduleHandle).toBeEnabled()
  await expect(reorderHandle(workspace, '课程模块丙')).toBeEnabled()
  await returnToLibraries()
  await openParent('另一父库')
  await expect(names).toHaveText(['另一模块甲', '另一模块乙'])
  await returnToLibraries()
  await openParent('课程父库')
  await expect(names).toHaveText(savedFromOutline)

  await returnToLibraries()
  const search = workspace.getByRole('searchbox', { name: '查找素材库', exact: true })
  await search.fill('课程父库')
  await expect(names).toHaveText(['课程父库'])
  await openParent('课程父库')
  await category.locator('.category-outline-label').click()
  await expect(search).toHaveValue('课程父库')
  await expect(names).toHaveText(['课程父库'])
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

test.describe('touch ordering', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('holding a touch reorder handle still at the list edge does not scroll until it moves', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '真实触摸拖动通过 Chromium CDP 派发')
    const state = await openCategories(page)
    const list = page.locator('.material-category-list')
    const category = list.locator('.category-outline-mobile-row[data-category-key="category:2"]')
    const handle = category.getByRole('button', { name: '拖动排序 学习', exact: true })
    const start = await handle.evaluate((element) => {
      const scrollList = element.closest('.material-category-list')!
      scrollList.scrollTop += element.getBoundingClientRect().bottom - scrollList.getBoundingClientRect().bottom + 4
      const bounds = element.getBoundingClientRect()
      return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2, scrollTop: scrollList.scrollTop }
    })
    await expect(handle).toBeInViewport({ ratio: 1 })
    const { x, y, scrollTop } = start
    const readScroll = () => list.evaluate((element) => element.scrollTop)
    const session = await page.context().newCDPSession(page)
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await expect(category).toHaveAttribute('data-dragging', 'true')
      // 两帧足以发现按住手柄时提前触发的自动滚动。
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      expect(await readScroll()).toBe(scrollTop)
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + 6 }] })
      await expect.poll(readScroll).toBeGreaterThan(scrollTop)
    } finally {
      await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      await session.detach()
    }
    await expect(category).not.toHaveAttribute('data-dragging', 'true')
    expect(state.moves).toHaveLength(0)
  })

  test('touch dragging a module handle persists its sibling order after reload', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '真实触摸拖动通过 Chromium CDP 派发')
    const state = await openCategories(page, { groups: hierarchyGroups })
    const workspace = structure(page)
    const openParent = () => card(page, 10).locator('.material-library-card-main').click()
    await openParent()
    await workspace.getByRole('radio', { name: '列表', exact: true }).click()
    await touchDragHandle(page, reorderHandle(workspace, '课程模块乙'), card(workspace, 11))
    const savedModules = ['课程模块乙', '课程模块甲', '课程模块丙', '课程模块丁']
    await expect(cardNames(workspace)).toHaveText(savedModules)
    expect(state.settingsWrites.at(-1)?.materialGroupOrderIds).toEqual([1, 2, 3, 10, 12, 11, 13, 14, 20, 21, 22])
    await page.reload()
    await openParent()
    await expect(cardNames(workspace)).toHaveText(savedModules)
  })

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
    await touchDragHandle(page, handle, rows.first())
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