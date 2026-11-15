import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { projectMaterialGroupHierarchy } from '../../shared/materialHierarchy.mjs'

type Mode = 'modules' | 'mixed'
type CategoryCreate = { name: string; parentId: number | null; requestId: string }
type GroupCreate = { name: string; categoryId: number | null; parentGroupId: number | null; contentMode: Mode; requestId: string }
type Write = { groupId: number; requestId: string; entries: Array<{ clientId: string; text: string }> }
const saveDialog = (page: Page) => page.getByRole('dialog', { name: '保存临时素材到素材库', exact: true })
const row = (page: Page, name: string) => saveDialog(page).getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })

async function fixture(page: Page, mode: Mode, siblingCount = 0) {
  const state = await openCategories(page)
  if (siblingCount) {
    state.data.categories.push(...Array.from({ length: siblingCount }, (_, index) => ({ ...state.data.categories[0], id: 1000 + index, name: `已有目录 ${index + 1}`, parentId: 1, sortOrder: index + 2 })))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('.material-category-outline')).toBeVisible()
  }
  await page.evaluate(async (value) => {
    const { rememberMaterialLibraryMode } = await import('../../src/modules/materialLibraryModes.ts')
    rememberMaterialLibraryMode(value)
  }, mode)
  const categoryCreates: CategoryCreate[] = []
  const groupCreates: GroupCreate[] = []
  const writes: Write[] = []
  let failNextRefresh = false
  let failedRefreshes = 0
  await page.route('**/api/create_material_category', async (route) => {
    const payload = route.request().postDataJSON() as CategoryCreate
    categoryCreates.push(payload)
    const id = 100 + categoryCreates.length
    state.data.categories.push({ ...state.data.categories[0], ...payload, id, groupCount: 0, itemCount: 0,
      sortOrder: Math.max(-1, ...state.data.categories.filter((category) => category.parentId === payload.parentId).map((category) => category.sortOrder)) + 1 })
    // 第二层回执成功、目录刷新失败；仍应能选择该层并继续创建。
    failNextRefresh = categoryCreates.length === 2
    await route.fulfill({ json: { message: '已创建', createdCategoryId: id, data: state.data } })
  })
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as GroupCreate
    groupCreates.push(payload)
    const id = 200 + groupCreates.length
    state.data.groups.push({ ...state.data.groups[0], ...payload, id, itemCount: 0, enabledCount: 0 })
    state.data.groups = projectMaterialGroupHierarchy(state.data.groups)
    await route.fulfill({ json: { message: '已创建', groupId: id, data: state.data } })
  })
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as Write
    writes.push(payload)
    await route.fulfill({ json: { message: '已保存', data: state.data, insertedIds: payload.entries.map((_, index) => 500 + index),
      insertedValues: payload.entries.map((entry) => entry.text),
      outcomes: payload.entries.map((entry, index) => ({ clientId: entry.clientId, status: 'saved', itemId: 500 + index })) } })
  })
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  const source = page.getByRole('dialog', { name: '选择生成范围', exact: true })
  await source.getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = source.getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('连续保存第一条\n连续保存第二条')
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await page.route('**/api/load_app_data', async (route) => {
    if (failNextRefresh) {
      failNextRefresh = false; failedRefreshes++
      return route.fulfill({ status: 503, json: { error: '目录刷新暂时不可用' } })
    }
    await route.fulfill({ json: state.data })
  })
  await saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true }).fill('连续创建后的内容库')
  await row(page, '工作').click()
  return { categoryCreates, groupCreates, writes, panel, failedRefreshes: () => failedRefreshes }
}

async function createPosition(page: Page, kind: '目录' | '素材库', name: string) {
  const dialog = saveDialog(page)
  await dialog.getByRole('button', { name: '新建', exact: true }).click()
  const create = page.getByRole('dialog', { name: '新建保存位置', exact: true })
  await create.getByRole('radio', { name: kind, exact: true }).check()
  await create.getByRole('textbox', { name: kind === '目录' ? '新目录名称' : '新素材库名称', exact: true }).fill(name)
  await create.getByRole('button', { name: '创建', exact: true }).click()
  await expect(create).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue('连续创建后的内容库')
  await expect(dialog.locator('[aria-selected="true"]')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await expect(dialog.getByText('将 2 条素材永久保存，临时素材仍可继续使用。', { exact: true })).toBeVisible()
  // 不让 click 的自动滚动掩盖新节点尚未挂载或藏在视口外的问题。
  await expect(row(page, name)).toBeInViewport()
  // 每次创建之后均由用户重新选中位置，不依赖自动选择或旧的目标 ID。
  await row(page, name).click()
  await expect(row(page, name)).toHaveAttribute('aria-selected', 'true')
}

for (const mode of ['modules', 'mixed'] as const) {
  test(`temporary materials continuously create three directories and three parent libraries in ${mode} mode`, async ({ page }) => {
    const { categoryCreates, groupCreates, writes, panel, failedRefreshes } = await fixture(page, mode)
    for (let level = 1; level <= 3; level++) await createPosition(page, '目录', `连续目录第${level}层`)
    for (let level = 1; level <= 3; level++) await createPosition(page, '素材库', `连续上级库第${level}层`)
    expect(failedRefreshes()).toBe(1)
    expect(categoryCreates.map(({ parentId }) => parentId)).toEqual([1, 101, 102])
    expect(groupCreates.map(({ categoryId, parentGroupId, contentMode }) => ({ categoryId, parentGroupId, contentMode }))).toEqual([
      { categoryId: 103, parentGroupId: null, contentMode: mode },
      { categoryId: 103, parentGroupId: 201, contentMode: mode },
      { categoryId: 103, parentGroupId: 202, contentMode: mode },
    ])
    expect(writes).toHaveLength(0)
    await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
    await expect(saveDialog(page)).toHaveCount(0)
    expect(groupCreates).toHaveLength(4)
    expect(groupCreates[3]).toMatchObject({ name: '连续创建后的内容库', categoryId: 103, parentGroupId: 203, contentMode: 'mixed' })
    expect(new Set([...categoryCreates, ...groupCreates].map(({ requestId }) => requestId)).size).toBe(7)
    expect(writes).toHaveLength(1)
    expect(writes[0].groupId).toBe(204)
    expect(writes[0].entries.map(({ text }) => text)).toEqual(['连续保存第一条', '连续保存第二条'])
    await expect(panel.getByText('暂存 2 条素材', { exact: true })).toBeVisible()
  })
}

test('creating a third directory reveals it after the selected parent ancestor was collapsed', async ({ page }) => {
  const { categoryCreates, failedRefreshes } = await fixture(page, 'mixed')
  await createPosition(page, '目录', '连续目录第1层')
  await createPosition(page, '目录', '连续目录第2层')
  await saveDialog(page).getByRole('button', { name: '折叠 工作', exact: true }).click()
  await expect(row(page, '连续目录第2层')).toHaveCount(0)
  await createPosition(page, '目录', '连续目录第3层')
  expect(categoryCreates.map(({ parentId }) => parentId)).toEqual([1, 101, 102])
  expect(failedRefreshes()).toBe(1)
})

test('new positions remain visible in a windowed outline before selection and continuous creation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const { groupCreates, writes } = await fixture(page, 'mixed', 260)
  await createPosition(page, '目录', '末尾新建目录')
  await createPosition(page, '素材库', '末尾目录中的上级库')
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(groupCreates.at(-1)).toMatchObject({ name: '连续创建后的内容库', categoryId: 101, parentGroupId: 201 })
  expect(writes).toHaveLength(1)
  expect(writes[0].groupId).toBe(202)
})