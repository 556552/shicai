import { expect, test, type Locator, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'

const groups = [
  { id: 1, name: '普通素材库', categoryId: 1, parentGroupId: null, contentMode: 'direct' as const, itemCount: 2, enabledCount: 1, sizeBytes: 2048 },
  { id: 10, name: '项目素材库', categoryId: 1, parentGroupId: null, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0, moduleCount: 2, availableModuleCount: 2, aggregateItemCount: 4, aggregateEnabledCount: 2, sizeBytes: 4096 },
  { id: 11, name: '名称较长的模块素材库用于检查手机布局和完整管理入口', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 1, sizeBytes: 2048, description: '模块也是素材库，名称和说明需要保留在卡片可用宽度内。' },
  { id: 12, name: '另一个模块素材库', categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const, itemCount: 2, enabledCount: 1, sizeBytes: 2048 },
]

const card = (scope: Page | Locator, id: number) => scope.locator(`.material-library-card:is([data-material-group-id="${id}"], [data-hierarchy-node-id="${id}"])`)
const structure = (page: Page) => page.getByLabel('素材库结构管理', { exact: true })
const categorySidebar = (scope: Page | Locator) => scope.locator('.material-library-browser').getByRole('complementary', { name: '素材库大类', exact: true })
const outlineRow = (sidebar: Locator, key: string, mobile = false) => sidebar.locator(`.category-outline-${mobile ? 'mobile-list' : 'tree'} [data-category-key="${key}"]`)
const styles = (element: Locator, properties: string[]) => element.evaluate((node, names) => {
  const computed = getComputedStyle(node)
  return Object.fromEntries(names.map((name) => [name, computed.getPropertyValue(name)]))
}, properties)

async function expectOutlineMarker(row: Locator, label: string, mobile: boolean) {
  const caption = row.locator('.category-outline-marker-label')
  if (mobile) {
    await expect(caption).toBeVisible()
    await expect(caption).toHaveText(label)
  } else await expect(caption).toBeHidden()
  await expect(row.locator('.category-outline-marker-icon')).toBeVisible()
  await expect(mobile ? row.locator('.category-outline-mobile-select') : row).toHaveAccessibleDescription(label)
}

async function openLibraries(page: Page) {
  const state = await openCategories(page, { groups })
  const mutations: Array<{ command: string; payload: Record<string, unknown> }> = []
  let nextId = 100
  await page.route(/\/api\/(create_group|rename_group|move_material_group)$/, async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()!
    const payload = route.request().postDataJSON() as Record<string, unknown>
    mutations.push({ command, payload })
    let source = state.data.groups.find((entry) => entry.id === Number(payload.id))
    if (command === 'create_group') {
      source = { ...state.data.groups[0], id: nextId++, name: String(payload.name), parentGroupId: Number(payload.parentGroupId), contentMode: 'direct', itemCount: 0, enabledCount: 0 }
      state.data.groups.push(source)
    } else if (source && command === 'rename_group') source.name = String(payload.name)
    else if (source && command === 'move_material_group') {
      source.parentGroupId = payload.parentGroupId == null ? null : Number(payload.parentGroupId)
      source.categoryId = state.data.groups.find((entry) => entry.id === source?.parentGroupId)?.categoryId ?? source.categoryId
    }
    for (const parent of state.data.groups.filter((entry) => entry.contentMode === 'modules')) {
      const children = state.data.groups.filter((entry) => entry.parentGroupId === parent.id)
      parent.moduleCount = children.length
      parent.availableModuleCount = children.length
      parent.aggregateItemCount = children.reduce((sum, entry) => sum + entry.itemCount, 0)
      parent.aggregateEnabledCount = children.reduce((sum, entry) => sum + entry.enabledCount, 0)
    }
    await route.fulfill({ json: { message: '素材库操作已完成', groupId: source?.id, data: state.data } })
  })
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    state.settingsWrites.push(settings)
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') state.data.activeGroupId = settings.defaultGroupId
    await route.fulfill({ json: { message: '设置已保存', data: state.data } })
  })
  await page.route('**/api/load_material_page', async (route) => {
    const { groupId } = route.request().postDataJSON() as { groupId: number }
    const item = { ...state.data.items[0], groupId, value: `素材库 ${groupId} 的验收素材` }
    await route.fulfill({ json: { items: [item], total: 1, offset: 0, limit: 60, hasMore: false } })
  })
  return { state, mutations }
}

/** 同时检查页面和卡片的实际内容边界，不能只靠 overflow:hidden 隐藏溢出。 */
async function expectFits(page: Page, root: Locator) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  expect(await root.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await expect.poll(() => root.locator('.material-library-card').evaluateAll((cards) => cards.flatMap((element) => {
    const outer = element.getBoundingClientRect()
    return [...element.querySelectorAll('.material-library-card-main, .material-library-card-actions')]
      .filter((child) => { const bounds = child.getBoundingClientRect(); return bounds.left < outer.left - 1 || bounds.right > outer.right + 1 || bounds.top < outer.top - 1 || bounds.bottom > outer.bottom + 1 })
      .map((child) => child.className)
  }))).toEqual([])
}

for (const mobile of [false, true]) {
  test(`root and module libraries share page and card presentation with usable grid/list modes ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 })
    await openLibraries(page)
    const main = page.locator('.material-library-page')
    const headingStyle = await styles(main.locator('.workspace-page-header h1'), ['font-size', 'font-weight', 'line-height'])
    const iconStyle = await styles(main.locator('.workspace-identity-page'), ['color', 'background-color', 'width', 'height'])
    const headerActionStyle = await styles(main.locator('.workspace-page-header-actions .native-action-button').first(), ['min-height', 'padding', 'font-size', 'border-radius'])
    const browserStyle = await styles(main.locator('.material-library-browser'), ['display', 'grid-template-columns', 'flex-direction'])
    const rootSidebar = categorySidebar(main)
    await expect(rootSidebar).toBeVisible()
    await expectOutlineMarker(outlineRow(rootSidebar, 'unclassified', mobile), '分类', mobile)
    await expectOutlineMarker(outlineRow(rootSidebar, 'category:1', mobile), '分类', mobile)
    const rootCard = card(page, 10)
    const cardStyle = await styles(rootCard, ['padding', 'border-radius', 'background-color'])
    const entryStyle = await styles(rootCard.locator('.material-library-card-main'), ['display', 'align-items', 'gap', 'padding', 'text-align'])
    const actionStyle = await styles(rootCard.locator('.material-library-card-actions'), ['display', 'align-items', 'justify-content', 'gap'])
    if (process.env.UNIFIED_LIBRARY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/material-library-root-${mobile ? 'mobile' : 'desktop'}.png` })
    await rootCard.locator('.material-library-card-main').click()
    const workspace = structure(page)
    await expect(workspace).toBeVisible()
    await expect(workspace.locator('.workspace-page-header h1')).toHaveText('项目素材库')
    const sidebar = categorySidebar(workspace)
    await expect(sidebar).toBeVisible()
    expect(await styles(workspace.locator('.material-library-browser'), ['display', 'grid-template-columns', 'flex-direction'])).toEqual(browserStyle)
    const parentRow = outlineRow(sidebar, 'library:10', mobile)
    await expectOutlineMarker(parentRow, '一级库', mobile)
    await expectOutlineMarker(outlineRow(sidebar, 'library:1', mobile), '一级库', mobile)
    if (process.env.UNIFIED_LIBRARY_VISUAL_CHECK) await page.screenshot({ path: `/tmp/material-library-modules-${mobile ? 'mobile' : 'desktop'}.png` })
    if (mobile) await expect(parentRow.locator('.category-outline-mobile-select')).toHaveAttribute('aria-current', 'page')
    else await expect(parentRow).toHaveAttribute('aria-selected', 'true')
    expect(await styles(workspace.locator('.workspace-page-header h1'), ['font-size', 'font-weight', 'line-height'])).toEqual(headingStyle)
    expect(await styles(workspace.locator('.workspace-identity-page'), ['color', 'background-color', 'width', 'height'])).toEqual(iconStyle)
    expect(await styles(workspace.locator('.workspace-page-header-actions .native-action-button').first(), ['min-height', 'padding', 'font-size', 'border-radius'])).toEqual(headerActionStyle)
    const moduleCard = card(workspace, 11)
    await expect(moduleCard.locator('.material-library-card-main [data-workspace-icon="materials"]')).toBeVisible()
    await expect(moduleCard.locator('.material-library-card-title-line strong')).toHaveText(groups[2].name)
    await expect(moduleCard.getByRole('button', { name: `管理素材库 ${groups[2].name}`, exact: true })).toBeVisible()
    await expect(moduleCard.getByRole('button', { name: `置顶素材库 ${groups[2].name}`, exact: true })).toBeVisible()
    expect(await styles(moduleCard, ['padding', 'border-radius', 'background-color'])).toEqual(cardStyle)
    expect(await styles(moduleCard.locator('.material-library-card-main'), ['display', 'align-items', 'gap', 'padding', 'text-align'])).toEqual(entryStyle)
    expect(await styles(moduleCard.locator('.material-library-card-actions'), ['display', 'align-items', 'justify-content', 'gap'])).toEqual(actionStyle)
    await moduleCard.getByRole('button', { name: `置顶素材库 ${groups[2].name}`, exact: true }).click()
    await expect(moduleCard.getByRole('button', { name: `取消置顶素材库 ${groups[2].name}`, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expectFits(page, workspace)
    await workspace.getByRole('radio', { name: '列表', exact: true }).click()
    await expect(workspace.locator('.material-library-grid')).toHaveAttribute('data-view', 'list')
    await expect(moduleCard.locator('.material-library-row-metadata')).toContainText('KB')
    await expectFits(page, workspace)
    // 子目录与主目录共享显示偏好，返回后不应又回到另一种展示形式。
    await workspace.getByRole('combobox', { name: '素材库排序', exact: true }).selectOption('size-desc')
    await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
    await workspace.getByRole('button', { name: '返回素材库', exact: true }).click()
    await expect(page.getByRole('radio', { name: '列表', exact: true })).toBeChecked()
    await expect(page.getByRole('combobox', { name: '素材库排序', exact: true })).toHaveValue('size-desc')
    await expectFits(page, main)
    await card(page, 10).locator('.material-library-card-main').click()
    await expect(workspace.getByRole('radio', { name: '列表', exact: true })).toBeChecked()
    await workspace.getByRole('radio', { name: '卡片', exact: true }).click()
    await expect(workspace.locator('.material-library-grid')).toHaveAttribute('data-view', 'grid')
    // 前面已验证排序偏好同步，手柄布局需回到可手动排序状态。
    await workspace.getByRole('combobox', { name: '素材库排序', exact: true }).selectOption('manual')
    if (mobile) await parentRow.locator('.category-outline-mobile-enter').click()
    const moduleRow = outlineRow(sidebar, 'library:11', mobile)
    await expectOutlineMarker(moduleRow, '二级库', mobile)
    if (!mobile && await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
      // 默认栏宽下子库的单个排序把手和名称共用一行，悬停前后行高稳定。
      const idleHeight = (await moduleRow.boundingBox())!.height
      await moduleRow.hover()
      const tools = (await moduleRow.locator('.category-outline-actions').boundingBox())!
      const copy = (await moduleRow.locator('.category-outline-copy').boundingBox())!
      expect(tools.y).toBeLessThan(copy.y + copy.height)
      expect((await moduleRow.boundingBox())!.height).toBe(idleHeight)
    }
    if (mobile) {
      const select = moduleRow.locator('.category-outline-mobile-select')
      await select.focus()
      const handle = moduleRow.getByRole('button', { name: `拖动排序 ${groups[2].name}`, exact: true })
      const selectBox = (await select.boundingBox())!
      const handleBox = (await handle.boundingBox())!
      // 单个排序手柄与库名同行，多按钮分类工具仍保留单独的触控区域。
      expect(handleBox.y).toBeLessThan(selectBox.y + selectBox.height)
      expect(handleBox.y + handleBox.height).toBeGreaterThan(selectBox.y)
      if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) expect(Math.min(handleBox.width, handleBox.height)).toBeGreaterThanOrEqual(44)
    }
    if (mobile && process.env.UNIFIED_LIBRARY_VISUAL_CHECK) await sidebar.screenshot({ path: '/tmp/material-library-outline-mobile.png' })
    await moduleRow.locator(mobile ? '.category-outline-mobile-select' : '.category-outline-label').click()
    await expect(page.locator('.material-library-dialog')).toContainText(groups[2].name)
  })

  test(`module creation, rename, moving out and moving back retain their library behavior ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 })
    const { mutations } = await openLibraries(page)
    await card(page, 10).locator('.material-library-card-main').click()
    const workspace = structure(page)
    await workspace.getByRole('button', { name: '新建素材库', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '创建素材库', exact: true })
    await dialog.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('新建子库')
    await dialog.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('direct')
    await dialog.getByRole('button', { name: '创建并打开', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.material-library-dialog')).toContainText('新建子库')
    await page.getByRole('button', { name: '关闭素材库内容', exact: true }).click()
    const created = card(workspace, 100)
    await expect(created).toContainText('新建子库')
    await workspace.getByRole('radio', { name: '列表', exact: true }).click()
    await created.getByRole('button', { name: '管理素材库 新建子库', exact: true }).click()
    await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
    await workspace.getByRole('textbox', { name: '编辑素材库名称', exact: true }).fill('重命名后的子库')
    // 列表的三列按直接子节点放置，编辑操作不能占用时间与大小所在的中间列。
    await expect.poll(() => created.evaluate((element) => [...element.children].map((child) =>
      ['material-library-card-main', 'material-library-row-metadata', 'material-library-card-actions'].find((name) => child.classList.contains(name)) ?? child.tagName,
    ))).toEqual(['material-library-card-main', 'material-library-row-metadata', 'material-library-card-actions'])
    await expectFits(page, workspace)
    await workspace.getByRole('button', { name: '保存', exact: true }).click()
    await created.getByRole('button', { name: '管理素材库 重命名后的子库', exact: true }).click()
    await page.getByRole('menuitem', { name: '移出到所属目录', exact: true }).click()
    await expect(created).toHaveCount(0)
    await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
    await expect(card(workspace, 100)).toContainText('重命名后的子库')
    await card(workspace, 10).locator('.material-library-card-main').click()
    await workspace.getByRole('button', { name: '迁入素材库', exact: true }).click()
    await workspace.getByRole('combobox', { name: '选择迁入的已有素材库', exact: true }).selectOption('100')
    await workspace.getByRole('button', { name: '确认迁入', exact: true }).click()
    await expect(created).toContainText('重命名后的子库')
    await expectFits(page, workspace)
    await created.locator('.material-library-card-main').click()
    await expect(page.locator('.material-library-dialog')).toContainText('重命名后的子库')
    expect(mutations.map(({ command }) => command)).toEqual(['create_group', 'rename_group', 'move_material_group', 'move_material_group'])
    expect(mutations[0].payload).toMatchObject({ contentMode: 'direct', parentGroupId: 10 })
    expect(mutations[2].payload).toMatchObject({ id: 100, parentGroupId: null })
    expect(mutations[3].payload).toMatchObject({ id: 100, parentGroupId: 10 })
  })
}

test('one sidebar nests libraries and modules under custom and unclassified categories', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openCategories(page, { groups: [
    ...groups.map((group) => group.id === 10 || group.parentGroupId === 10 ? { ...group, categoryId: 11 } : group),
    { id: 20, name: '学习素材库', categoryId: 2 },
    { id: 30, name: '未分类素材库', categoryId: null, contentMode: 'modules', moduleCount: 1 },
    { id: 31, name: '未分类的模块', categoryId: null, parentGroupId: 30, contentMode: 'direct' },
  ] })
  const workspace = structure(page)
  const sidebar = categorySidebar(page)
  const nestedCategory = outlineRow(sidebar, 'category:11')
  const otherCategory = outlineRow(sidebar, 'category:2')
  const parentRow = outlineRow(sidebar, 'library:10')
  const moduleRow = outlineRow(sidebar, 'library:11')
  const allLibraries = sidebar.getByRole('button', { name: /^全部素材库/ })
  const unclassified = outlineRow(sidebar, 'unclassified')
  await expect(nestedCategory).toHaveCount(0)
  await card(page, 10).locator('.material-library-card-main').click()
  await expect(nestedCategory).toHaveAttribute('aria-level', '2')
  await expect(parentRow).toHaveAttribute('aria-level', '3')
  await expect(parentRow).toHaveAttribute('aria-selected', 'true')
  await expect(moduleRow).toHaveAttribute('aria-level', '4')
  await expect(workspace.getByText('工作 › 项目甲 › 项目素材库', { exact: true })).toBeVisible()

  // 分类切换退出当前父库，列表只显示新范围的顶层素材库。
  await allLibraries.click()
  await expect(allLibraries).toHaveAttribute('aria-current', 'page')
  await expect(card(workspace, 11)).toHaveCount(0)
  await outlineRow(sidebar, 'category:1').press('ArrowRight')
  await nestedCategory.press('ArrowRight')
  await parentRow.locator('.category-outline-label').click()
  await expect(parentRow).toHaveAttribute('aria-selected', 'true')
  await unclassified.locator('.category-outline-label').click()
  await expect(unclassified).toHaveAttribute('aria-selected', 'true')
  await expect(card(workspace, 30)).toBeVisible()
  await expect(card(workspace, 10)).toHaveCount(0)
  await unclassified.press('ArrowRight')
  await outlineRow(sidebar, 'library:30').locator('.category-outline-label').click()
  await expect(outlineRow(sidebar, 'library:30')).toHaveAttribute('aria-selected', 'true')
  await expect(outlineRow(sidebar, 'library:31')).toHaveAttribute('aria-level', '3')
  await expect(card(workspace, 31)).toBeVisible()

  await allLibraries.click()
  await card(workspace, 10).locator('.material-library-card-main').click()
  await otherCategory.locator('.category-outline-label').click()
  await expect(otherCategory).toHaveAttribute('aria-selected', 'true')
  await expect(card(workspace, 20)).toBeVisible()
  await expect(card(workspace, 11)).toHaveCount(0)
  await workspace.getByRole('button', { name: '返回素材库', exact: true }).click()
  await expect(workspace).toHaveCount(0)
  await expect(otherCategory).toHaveAttribute('aria-selected', 'true')
  await expect(card(page, 20)).toBeVisible()
  await expect(card(page, 10)).toHaveCount(0)
})

test('the outline retains keyboard focus when opening a parent library and scrolls to the focused row', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'desktop tree keyboard navigation')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openCategories(page, { groups: [...groups, ...Array.from({ length: 24 }, (_, index) => ({
    id: 100 + index, name: `验收子库 ${index + 1}`, categoryId: 1, parentGroupId: 10, contentMode: 'direct' as const,
  }))] })
  const sidebar = categorySidebar(page)
  const parent = outlineRow(sidebar, 'library:10')
  await outlineRow(sidebar, 'category:1').press('ArrowRight')
  await parent.press('Enter')
  await expect(structure(page).getByRole('heading', { name: '项目素材库' })).toBeVisible()
  await expect(parent).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(outlineRow(sidebar, 'library:11')).toBeFocused()

  const lastCategory = outlineRow(sidebar, 'category:4')
  await expect(lastCategory).not.toBeInViewport()
  await page.keyboard.press('End')
  await expect(lastCategory).toBeFocused()
  await expect(lastCategory).toBeInViewport({ ratio: 0.9 })
})

test('explicitly choosing the current management category also selects it in the overview', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'desktop tree selection')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openCategories(page, { groups: [...groups, { id: 20, name: '学习素材库', categoryId: 2 }] })
  const workspace = structure(page)
  const sidebar = categorySidebar(page)
  const category = outlineRow(sidebar, 'category:1')
  await expect(sidebar.getByRole('button', { name: /^全部素材库/ })).toHaveAttribute('aria-current', 'page')
  await card(page, 10).locator('.material-library-card-main').click()
  await workspace.getByRole('button', { name: '返回库列表', exact: true }).click()
  await expect(category).toHaveAttribute('aria-selected', 'true')
  await category.locator('.category-outline-label').click()
  await workspace.getByRole('button', { name: '返回素材库', exact: true }).click()
  await expect(workspace).toHaveCount(0)
  await expect(category).toHaveAttribute('aria-selected', 'true')
  await expect(card(page, 20)).toHaveCount(0)
})

test('reopening a library on mobile locates its current branch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openCategories(page, { groups: [...groups, { id: 20, name: '学习素材库', categoryId: 2 }] })
  await page.getByRole('button', { name: '素材库与模块管理', exact: true }).click()
  const workspace = structure(page)
  const sidebar = categorySidebar(workspace)
  const currentLevel = sidebar.locator('.category-outline-mobile-level strong')
  const parent = outlineRow(sidebar, 'library:10', true).locator('.category-outline-mobile-select')
  await card(workspace, 10).locator('.material-library-card-main').click()
  await expect(parent).toHaveAttribute('aria-current', 'page')
  await sidebar.getByRole('button', { name: '返回 分类与素材库', exact: true }).click()
  await outlineRow(sidebar, 'category:2', true).locator('.category-outline-mobile-enter').click()
  await expect(currentLevel).toHaveText('学习')
  await sidebar.getByRole('button', { name: /^全部素材库/ }).click()
  await card(workspace, 10).locator('.material-library-card-main').click()
  await expect(currentLevel).toHaveText('工作')
  await expect(parent).toHaveAttribute('aria-current', 'page')
})

test('resizing between tree and drill-down keeps the selected library and expanded branch', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.isMobile, 'desktop window resizing')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openLibraries(page)
  await card(page, 10).locator('.material-library-card-main').click()
  const sidebar = categorySidebar(structure(page))
  const parent = outlineRow(sidebar, 'library:10')
  await expect(parent).toHaveAttribute('aria-selected', 'true')
  await expect(outlineRow(sidebar, 'library:11')).toBeVisible()
  await expect(sidebar.locator('.category-outline-mobile')).toHaveCount(0)

  await page.setViewportSize({ width: 390, height: 844 })
  // 只挂载当前导航形态，隐藏目录不再重复持有整棵树及交互节点。
  await expect(sidebar.locator('.category-outline-tree')).toHaveCount(0)
  const mobileParent = outlineRow(sidebar, 'library:10', true)
  await expect(mobileParent.locator('.category-outline-mobile-select')).toHaveAttribute('aria-current', 'page')
  await mobileParent.locator('.category-outline-mobile-enter').click()
  await expect(outlineRow(sidebar, 'library:11', true)).toBeVisible()

  await page.setViewportSize({ width: 1440, height: 1000 })
  await expect(sidebar.locator('.category-outline-mobile')).toHaveCount(0)
  await expect(parent).toHaveAttribute('aria-selected', 'true')
  await expect(parent).toHaveAttribute('aria-expanded', 'true')
  await expect(outlineRow(sidebar, 'library:11')).toBeVisible()
  await parent.dispatchEvent('keydown', { key: 'ArrowLeft', isComposing: true })
  await expect(parent).toHaveAttribute('aria-expanded', 'true')
  await parent.press('ArrowLeft')
  await expect(outlineRow(sidebar, 'library:11')).toHaveCount(0)
  await parent.press('ArrowRight')
  await expect(outlineRow(sidebar, 'library:11')).toBeVisible()
})