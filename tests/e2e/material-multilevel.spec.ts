import { expect, test, type Page } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { projectMaterialGroupHierarchy } from '../../shared/materialHierarchy.mjs'

type Mode = 'direct' | 'modules' | 'mixed'
type Create = { name: string; categoryId: number | null; parentGroupId: number | null; contentMode: Mode; requestId?: string }
type Write = { groupId: number; requestId: string; entries: Array<{ clientId: string; text: string }> }
const saveDialog = (page: Page) => page.getByRole('dialog', { name: '保存临时素材到素材库', exact: true })
const sourceDialog = (page: Page) => page.getByRole('dialog', { name: '选择生成范围', exact: true })
const row = (page: Page, name: string) => saveDialog(page).getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) })

async function fixture(page: Page) {
  const groups = [{ id: 1, name: '原有内容库', categoryId: 1, parentGroupId: null, contentMode: 'direct' as Mode, itemCount: 1, enabledCount: 1 },
    ...Array.from({ length: 12 }, (_, offset) => ({ id: 10 + offset, name: '第' + (offset + 1) + '层素材库',
      categoryId: 1, parentGroupId: offset ? 9 + offset : null, contentMode: (offset % 2 ? 'mixed' : 'modules') as Mode,
      itemCount: offset % 2 ? 1 : 0, enabledCount: offset % 2 ? 1 : 0 }))]
  const state = await openCategories(page, { groups: projectMaterialGroupHierarchy(groups) })
  const creates: Create[] = []
  const writes: Write[] = []
  const modeChanges: Array<{ id: number; contentMode: Mode; requestId: string; expectedContentMode: Mode }> = []
  await page.route('**/api/create_group', async (route) => {
    const payload = route.request().postDataJSON() as Create
    creates.push(payload)
    const id = 100 + creates.length
    state.data.groups.push({ ...state.data.groups[0], ...payload, id, itemCount: 0, enabledCount: 0 })
    state.data.groups = projectMaterialGroupHierarchy(state.data.groups)
    await route.fulfill({ json: { message: '已创建', groupId: id, data: state.data } })
  })
  await page.route('**/api/set_group_content_mode', async (route) => {
    const payload = route.request().postDataJSON() as typeof modeChanges[number]
    modeChanges.push(payload)
    const group = state.data.groups.find((entry) => entry.id === payload.id)!
    group.contentMode = payload.contentMode
    await route.fulfill({ json: { message: '已更新', groupId: group.id, data: state.data } })
  })
  await page.route('**/api/add_complex_items', async (route) => {
    const payload = route.request().postDataJSON() as Write
    writes.push(payload)
    await route.fulfill({ json: { message: '已保存', data: state.data, insertedIds: payload.entries.map((_, index) => 500 + index),
      insertedValues: payload.entries.map((entry) => entry.text),
      outcomes: payload.entries.map((entry, index) => ({ clientId: entry.clientId, status: 'saved', itemId: 500 + index })) } })
  })
  await page.locator('.mobile-nav [data-mobile-tab-value="generator"]').or(page.locator('[data-workspace-module="generator"]')).filter({ visible: true }).first().click()
  await sourceDialog(page).getByRole('radio', { name: '简单生成', exact: true }).click()
  const panel = sourceDialog(page).getByRole('region', { name: '简单生成', exact: true })
  await panel.getByRole('textbox', { name: '按行添加素材，每行一条', exact: true }).fill('第一条临时素材\n第二条临时素材')
  await panel.getByRole('button', { name: '添加到临时素材', exact: true }).click()
  await panel.getByRole('button', { name: '保存到素材库', exact: true }).click()
  await saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true }).fill('本次永久保存')
  return { state, creates, writes, modeChanges, panel }
}

test('temporary saving traverses twelve alternating container and mixed levels and uses the explicitly selected parent', async ({ page }) => {
  const { creates, writes, panel } = await fixture(page)
  for (let level = 1; level < 12; level++) {
    await saveDialog(page).getByRole('button', { name: '展开 第' + level + '层素材库', exact: true }).click()
  }
  const parent = row(page, '第12层素材库')
  await expect(parent).toHaveAttribute('data-depth-capped', 'true')
  await parent.click()
  await saveDialog(page).getByRole('button', { name: '新建', exact: true }).click()
  const create = page.getByRole('dialog', { name: '新建保存位置', exact: true })
  await expect(create.getByRole('radio', { name: '目录', exact: true })).toBeDisabled()
  await expect(create.getByRole('radio', { name: '素材库', exact: true })).toBeChecked()
  await create.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('第13层新位置')
  await create.getByRole('button', { name: '创建', exact: true }).click()
  await expect(create).toHaveCount(0)
  expect(creates[0]).toMatchObject({ name: '第13层新位置', parentGroupId: 21, contentMode: 'mixed' })
  // 创建位置不等于确认保存位置；名称和临时素材在整段建树过程中都保留。
  await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue('本次永久保存')
  await row(page, '第13层新位置').click()
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(creates).toHaveLength(2)
  expect(creates[1]).toMatchObject({ name: '本次永久保存', parentGroupId: 101, contentMode: 'mixed' })
  expect(writes).toHaveLength(1)
  expect(writes[0].groupId).toBe(102)
  expect(writes[0].entries.map((entry) => entry.text)).toEqual(['第一条临时素材', '第二条临时素材'])
  await expect(panel.getByText('暂存 2 条素材', { exact: true })).toBeVisible()
})

test('an existing content-only library gains child capability explicitly without moving its original material', async ({ page }) => {
  const { state, creates, writes, modeChanges } = await fixture(page)
  const original = { ...state.data.items[0] }
  await row(page, '原有内容库').click()
  await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  expect(modeChanges).toEqual([])
  await saveDialog(page).getByRole('button', { name: '启用子库', exact: true }).click()
  const mode = page.getByRole('dialog', { name: '素材库形式', exact: true })
  await expect(mode.getByRole('combobox', { name: '素材库形式', exact: true })).toHaveValue('mixed')
  await mode.getByRole('button', { name: '保存形式', exact: true }).click()
  await expect(mode).toHaveCount(0)
  expect(modeChanges).toHaveLength(1)
  expect(modeChanges[0]).toMatchObject({ id: 1, contentMode: 'mixed', expectedContentMode: 'direct' })
  expect(modeChanges[0].requestId).toBeTruthy()
  expect(state.data.items[0]).toEqual(original)
  await row(page, '原有内容库').click()
  await saveDialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await expect(saveDialog(page)).toHaveCount(0)
  expect(creates[0]).toMatchObject({ parentGroupId: 1, contentMode: 'mixed' })
  expect(writes[0].groupId).toBe(101)
  expect(state.data.items[0].groupId).toBe(1)
})


for (const destination of [
  { mode: 'modules', name: '第1层素材库', parentId: 10 },
  { mode: 'mixed', name: '第2层素材库', parentId: 11 },
]) {
  test(`a newly created location removed before refresh is not resurrected under ${destination.mode}`, async ({ page }) => {
    const { state } = await fixture(page)
    await page.route('**/api/create_group', async (route) => {
      const payload = route.request().postDataJSON() as Create
      expect(payload.parentGroupId).toBe(destination.parentId)
      const created = { ...state.data.groups[0], ...payload, id: 101, itemCount: 0, enabledCount: 0 }
      // 创建回执已发出，另一客户端随后移除了新库；首次刷新目录中已经没有这个 ID。
      await route.fulfill({ json: { message: '已创建', groupId: created.id, data: { ...state.data, groups: [...state.data.groups, created] } } })
    })
    if (destination.mode === 'mixed') await saveDialog(page).getByRole('button', { name: '展开 第1层素材库', exact: true }).click()
    await row(page, destination.name).click()
    await saveDialog(page).getByRole('button', { name: '新建', exact: true }).click()
    const create = page.getByRole('dialog', { name: '新建保存位置', exact: true })
    await create.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('已被移除的新位置')
    await create.getByRole('button', { name: '创建', exact: true }).click()
    await expect(create).toHaveCount(0)
    await expect(row(page, '已被移除的新位置')).toHaveCount(0)
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeDisabled()
    await row(page, destination.name).click()
    await expect(saveDialog(page).getByRole('button', { name: '保存', exact: true })).toBeEnabled()
    await expect(saveDialog(page).getByRole('textbox', { name: '新素材库名称', exact: true })).toHaveValue('本次永久保存')
  })
}