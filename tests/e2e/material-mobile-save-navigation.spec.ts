import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { projectMaterialGroupHierarchy } from '../../shared/materialHierarchy.mjs'

type Mode = 'modules' | 'mixed'
type CategoryCreate = { name: string; parentId: number | null; requestId: string }
type GroupCreate = { name: string; categoryId: number | null; parentGroupId: number | null; contentMode: Mode | 'direct'; requestId: string }
type Write = { groupId: number; requestId: string; entries: Array<{ clientId: string; text: string }> }
const saveDialog = (page: Page) => page.getByRole('dialog', { name: '保存临时素材到素材库', exact: true })
const row = (page: Page, name: string) => saveDialog(page).getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })
const name = '手机完整链路保存的素材库'

async function setup(page: Page, mode: Mode) {
  const state = await openCategories(page, { settings: { theme: 'light' } })
  const original = { ...state.data.items[0] }
  const allItems = [{ ...original }]
  const categories: CategoryCreate[] = []
  const groups: GroupCreate[] = []
  const writes: Write[] = []
  function data() {
    state.data.groups = projectMaterialGroupHierarchy(state.data.groups.map((group) => ({ ...group,
      itemCount: allItems.filter((item) => item.groupId === group.id).length,
      enabledCount: allItems.filter((item) => item.groupId === group.id && item.enabled).length,
    })))
    state.data.items = allItems.filter((item) => item.groupId === state.data.activeGroupId)
    state.data.materialPage = { total: state.data.items.length, limit: 60, offset: 0, hasMore: false }
    return state.data
  }
  await page.route('**/api/load_app_data', (route) => route.fulfill({ json: data() }))
  await page.route('**/api/load_app_resources', async (route) => {
    const current = data()
    const resources = {
      materials: { activeGroupId: current.activeGroupId, groups: current.groups, categories: current.categories, items: current.items, materialPage: current.materialPage },
      settings: { settings: current.settings, presets: [] }, tags: { tagStats: [] },
      quotes: { quoteGroups: current.quoteGroups, quoteItems: [], quoteItemsTotal: 0, quoteItemsTruncated: false },
      history: { history: [], historyPage: current.historyPage }, memory: { memory: current.memory },
    }
    await route.fulfill({ json: { resources, versions: Object.fromEntries(Object.keys(resources).map((key) => [key, 1 + categories.length + groups.length + writes.length])) } })
  })
  await page.route('**/api/load_material_page', async (route) => {
    const { groupId } = route.request().postDataJSON() as { groupId: number }
    const items = allItems.filter((item) => item.groupId === groupId)
    await route.fulfill({ json: { items, total: items.length, limit: 60, offset: 0, hasMore: false } })
  })
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') state.data.activeGroupId = settings.defaultGroupId
    await route.fulfill({ json: { message: '已保存', data: data() } })
  })
  await page.route('**/api/create_material_category', async (route) => {
    const payload = route.request().postDataJSON() as CategoryCreate
    categories.push(payload)
    const id = 100 + categories.length
    state.data.categories.push({ ...state.data.categories[0], ...payload, id, groupCount: 0, itemCount: 0, sortOrder: state.data.categories.length })
    await route.fulfill({ json: { message: '已创建', createdCategoryId: id, data: data() } })
  })
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as GroupCreate
    groups.push(payload)
    const id = 200 + groups.length
    state.data.groups.push({ ...state.data.groups[0], ...payload, id, itemCount: 0, enabledCount: 0 })
    await route.fulfill({ json: { message: '已创建', groupId: id, data: data() } })
  })
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as Write
    writes.push(payload)
    const saved = payload.entries.map((entry, index) => ({ ...original, id: 500 + index, groupId: payload.groupId, value: entry.text }))
    allItems.push(...saved)
    await route.fulfill({ json: { message: '已保存', data: data(), insertedIds: saved.map((item) => item.id), insertedValues: saved.map((item) => item.value),
      outcomes: payload.entries.map((entry, index) => ({ clientId: entry.clientId, status: 'saved', itemId: saved[index].id })) } })
  })
  await page.evaluate(async (value) => (await import('../../src/modules/materialLibraryModes.ts')).rememberMaterialLibraryMode(value), mode)
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await source.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = source.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('手机连续创建第一条\n手机连续创建第二条')
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true }).fill(name)
  await row(page, '工作').click()
  return { state, original, allItems, categories, groups, writes, source, panel }
}
async function create(page: Page, type: '目录' | '素材库', value: string) {
  const save = saveDialog(page)
  await save.getByRole('button', { name: '新建', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '新建保存位置', exact: true })
  await dialog.getByRole('radio', { name: type, exact: true }).check()
  await dialog.getByRole('textbox', { name: type === '目录' ? '新目录名称' : '新素材库名称', exact: true }).fill(value)
  await dialog.getByRole('button', { name: '创建', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, value)).toBeInViewport()
  await expect(save.locator('[aria-selected="true"]')).toHaveCount(0)
  await expect(save.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await row(page, value).click()
  await expect(row(page, value)).toHaveAttribute('aria-selected', 'true')
  await expect(save.getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue(name)
}

for (const { width, mode } of [{ width: 320, mode: 'modules' }, { width: 390, mode: 'mixed' }] as const) {
  test(`mobile ${mode} creation saves to a reselected parent and reopens persisted contents before returning`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const { state, original, allItems, categories, groups, writes, source, panel } = await setup(page, mode)
    for (let level = 1; level <= 3; level++) await create(page, '目录', `手机目录第${level}层`)
    for (let level = 1; level <= 3; level++) await create(page, '素材库', `手机上级库第${level}层`)
    const save = saveDialog(page)
    await save.getByRole('button', { name: '新建', exact: true }).click()
    const cancelled = page.getByRole('dialog', { name: '新建保存位置', exact: true })
    const input = cancelled.getByRole('textbox', { name: '新素材库名称', exact: true })
    await input.fill('取消后不应创建的子库')
    await expect(input).toBeFocused()
    // 聚焦后缩小可视区，再取消和恢复，模拟手机键盘展开与收起的布局约束。
    await page.setViewportSize({ width, height: 500 })
    await expect(input).toBeInViewport({ ratio: 1 })
    await cancelled.getByRole('button', { name: '取消', exact: true }).click()
    await expect(cancelled).toHaveCount(0)
    await page.setViewportSize({ width, height: 844 })
    await expect(save.getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue(name)
    await expect(row(page, '手机上级库第3层')).toHaveAttribute('aria-selected', 'true')
    expect(categories).toHaveLength(3)
    expect(groups).toHaveLength(3)
    // 取消不清空草稿；用户重新选中的上级决定最终归属，不能沿用第三级旧目标。
    await row(page, '手机上级库第2层').click()
    await save.getByRole('button', { name: '保存', exact: true }).click()
    await expect(save).toHaveCount(0)
    expect(categories.map(({ parentId }) => parentId)).toEqual([1, 101, 102])
    expect(groups.map(({ parentGroupId }) => parentGroupId)).toEqual([null, 201, 202, 202])
    expect(writes).toHaveLength(1)
    expect(writes[0].groupId).toBe(204)
    expect(allItems.find((item) => item.id === original.id)).toEqual(original)
    expect(state.data.groups.find((group) => group.id === 204)?.itemCount).toBe(2)
    await expect(panel.getByText('暂存 2 条素材', { exact: true })).toBeVisible()
    await source.getByRole('button', { name: '取消', exact: true }).click()
    await page.locator('.mobile-nav [data-mobile-tab-value="materials"]').or(page.locator('[data-workspace-module="materials"]')).filter({ visible: true }).first().click()
    await page.locator('[data-material-group-id="201"] .material-library-card-main').click()
    const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
    const structure = page.getByLabel('素材库结构管理', { exact: true })
    const current = mode === 'modules' ? structure : content
    await current.getByRole('button', { name: '打开素材库 手机上级库第2层', exact: true }).click()
    await current.getByRole('button', { name: '打开素材库 手机上级库第3层', exact: true }).click()
    if (mode === 'modules') await expect(structure.getByRole('heading', { name: '手机上级库第3层', exact: true })).toBeVisible()
    else await expect(content.locator('.material-library-dialog-header strong')).toHaveText('手机上级库第3层')
    await current.getByRole('button', { name: mode === 'modules' ? '返回库列表' : '返回父库', exact: true }).click()
    await current.getByRole('button', { name: `打开素材库 ${name}`, exact: true }).click()
    await expect(content.locator('.material-library-dialog-header strong')).toHaveText(name)
    await expect(content.getByRole('button', { name: '返回父库', exact: true })).toBeInViewport({ ratio: 1 })
    await expect(content.locator('.material-display-button')).toHaveCount(2)
    await expect(content.locator('.material-display-button').nth(0)).toContainText('手机连续创建第一条')
    await expect(content.locator('.material-display-button').nth(1)).toContainText('手机连续创建第二条')
    await content.getByRole('button', { name: '返回父库', exact: true }).click()
    if (mode === 'modules') await expect(structure.getByRole('heading', { name: '手机上级库第2层', exact: true })).toBeVisible()
    else await expect(content.locator('.material-library-dialog-header strong')).toHaveText('手机上级库第2层')
    await current.getByRole('button', { name: mode === 'modules' ? '返回库列表' : '返回父库', exact: true }).click()
    if (mode === 'modules') await expect(structure.getByRole('heading', { name: '手机上级库第1层', exact: true })).toBeVisible()
    else await expect(content.locator('.material-library-dialog-header strong')).toHaveText('手机上级库第1层')
  })
}

test('a container parent retains search and loaded mixed children while returning to a changed parent navigates correctly', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const groups = [
    { id: 1, name: '原有内容库', categoryId: 1, contentMode: 'direct' as const, itemCount: 1, enabledCount: 1 },
    { id: 10, name: 'A模式多页父库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0 },
    { id: 200, name: '移动后的真实父库', categoryId: 1, contentMode: 'modules' as const, itemCount: 0, enabledCount: 0 },
    ...Array.from({ length: 85 }, (_, index) => ({ id: index + 20, name: `B模式混合子库 ${index + 1}`, categoryId: 1, parentGroupId: 10, contentMode: 'mixed' as const, itemCount: 1, enabledCount: 1 })),
    { id: 300, name: '用于接收目录刷新的孙库', categoryId: 1, parentGroupId: 104, contentMode: 'mixed' as const, itemCount: 1, enabledCount: 1 },
  ]
  const state = await openCategories(page, { groups: projectMaterialGroupHierarchy(groups) })
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') {
      state.data.activeGroupId = settings.defaultGroupId
      state.data.items[0] = { ...state.data.items[0], groupId: settings.defaultGroupId }
    }
    state.data.groups = projectMaterialGroupHierarchy(state.data.groups)
    await route.fulfill({ json: { message: '已保存', data: state.data } })
  })
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: state.data.items, total: 1, limit: 60, offset: 0, hasMore: false } }))
  await page.locator('[data-material-group-id="10"] .material-library-card-main').click()
  const structure = page.getByLabel('素材库结构管理', { exact: true })
  const search = structure.getByLabel('查找素材库', { exact: true })
  await search.fill('B模式混合子库')
  await structure.getByRole('button', { name: '继续显示 5 个素材库', exact: true }).click()
  const last = structure.getByRole('button', { name: '打开素材库 B模式混合子库 85', exact: true })
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  const grid = structure.getByRole('group', { name: '素材库列表', exact: true })
  const originalGrid = await grid.elementHandle()
  const scroll = () => grid.evaluate((element) => ({ list: element.scrollTop, page: element.closest('.workspace')?.scrollTop ?? 0 }))
  const before = await scroll()
  expect(before.page + before.list).toBeGreaterThan(0)
  await last.click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  await expect(content.locator('.material-library-dialog-header strong')).toHaveText('B模式混合子库 85')
  await content.getByRole('button', { name: '返回父库', exact: true }).click()
  await expect(content).toHaveCount(0)
  await expect(search).toHaveValue('B模式混合子库')
  await expect(grid.locator('[data-hierarchy-node-id]')).toHaveCount(85)
  await expect(last).toBeInViewport()
  await expect.poll(scroll).toEqual(before)
  expect(await originalGrid!.evaluate((element) => element === document.querySelector('[aria-label="素材库结构管理"] [aria-label="素材库列表"]'))).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('container-parent-preserved.png') })
  await last.click()
  await expect(content.locator('.material-library-dialog-header strong')).toHaveText('B模式混合子库 85')
  // 模拟另一客户端移动当前子库；置顶响应带回新目录，背景仍是旧父库。
  state.data.groups.find((group) => group.id === 104)!.parentGroupId = 200
  await content.getByRole('button', { name: '置顶素材库 用于接收目录刷新的孙库', exact: true }).click()
  await expect(content.getByRole('button', { name: '取消置顶素材库 用于接收目录刷新的孙库', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(content.locator('.material-library-children > header strong')).toHaveAttribute('title', '移动后的真实父库 › B模式混合子库 85')
  await content.getByRole('button', { name: '返回父库', exact: true }).click()
  await expect(content).toHaveCount(0)
  await expect(structure.getByRole('heading', { name: '移动后的真实父库', exact: true })).toBeVisible()
  await expect(structure.getByRole('button', { name: '打开素材库 B模式混合子库 85', exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('changed-parent-navigation.png') })
})