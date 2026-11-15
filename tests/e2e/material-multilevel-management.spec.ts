import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('mixed libraries retain own materials, navigate multiple levels and expose complete child management', async ({ page }) => {
  const state = await openCategories(page, { groups: [
    { id: 1, name: '混合父库', categoryId: 1, contentMode: 'mixed', itemCount: 1, moduleCount: 2 },
    { id: 2, name: '二层混合库', categoryId: 1, parentGroupId: 1, contentMode: 'mixed', itemCount: 1, moduleCount: 1 },
    { id: 3, name: '三层素材库', categoryId: 1, parentGroupId: 2, contentMode: 'direct', itemCount: 1 },
    { id: 4, name: '整理容器', categoryId: 1, parentGroupId: 1, contentMode: 'modules', itemCount: 0, moduleCount: 0 },
  ] })
  const writes: Array<{ command: string; payload: Record<string, unknown> }> = []
  const select = (id: number) => {
    state.data.activeGroupId = id
    const group = state.data.groups.find((entry) => entry.id === id)!
    state.data.items.splice(0, state.data.items.length, { ...state.data.items[0], id: id * 10, groupId: id, value: `${group.name}的本库素材` })
  }
  await page.route('**/api/save_app_settings', async (route) => {
    const { settings } = route.request().postDataJSON() as { settings: Record<string, unknown> }
    Object.assign(state.data.settings, settings)
    if (typeof settings.defaultGroupId === 'number') select(settings.defaultGroupId)
    await route.fulfill({ json: { message: '设置已保存', data: state.data } })
  })
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: state.data.items, total: 1, limit: 60, offset: 0, hasMore: false } }))
  await page.route(/\/api\/(rename_group|copy_group|archive_group|move_material_group)$/, async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()!
    const payload = route.request().postDataJSON() as Record<string, unknown>
    writes.push({ command, payload })
    const source = state.data.groups.find((group) => group.id === Number(payload.id))!
    if (command === 'rename_group') source.name = String(payload.name)
    if (command === 'copy_group') state.data.groups.push({ ...source, id: 100, name: `${source.name} 副本` })
    if (command === 'archive_group') state.data.groups = state.data.groups.filter((group) => group.id !== source.id)
    if (command === 'move_material_group') source.parentGroupId = Number(payload.parentGroupId)
    await route.fulfill({ json: { message: '管理已完成', groupId: command === 'copy_group' ? 100 : source.id, data: state.data } })
  })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  await expect(content.locator('.material-display-button').first()).toContainText('分类排序验收素材')
  await expect(content.getByRole('button', { name: '打开素材库 二层混合库', exact: true })).toBeVisible()
  await content.getByRole('button', { name: '打开素材库 二层混合库', exact: true }).click()
  await expect(content.locator('.material-display-button').first()).toContainText('二层混合库的本库素材')
  await expect(content.getByRole('button', { name: '打开素材库 三层素材库', exact: true })).toBeVisible()
  await content.getByRole('button', { name: '返回父库', exact: true }).click()
  await expect(content.locator('.material-display-button').first()).toContainText('混合父库的本库素材')
  await content.getByRole('button', { name: '管理素材库 二层混合库', exact: true }).click()
  await page.getByRole('menuitem', { name: '重命名', exact: true }).click()
  const rename = page.getByRole('dialog', { name: '重命名素材库', exact: true })
  await rename.getByRole('textbox', { name: '新素材库名称', exact: true }).fill('已改名子库')
  await rename.getByRole('button', { name: '保存', exact: true }).click()
  await expect(rename).toHaveCount(0)
  await content.getByRole('button', { name: '管理素材库 已改名子库', exact: true }).click()
  await page.getByRole('menuitem', { name: '复制素材库', exact: true }).click()
  await content.getByRole('button', { name: '管理素材库 已改名子库 副本', exact: true }).click()
  await page.getByRole('menuitem', { name: '归档素材库', exact: true }).click()
  await page.getByRole('button', { name: '确认归档', exact: true }).click()
  await expect(content.getByRole('button', { name: '打开素材库 已改名子库 副本', exact: true })).toHaveCount(0)
  await expect(content.locator('.material-display-button').first()).toContainText('混合父库的本库素材')
  await content.getByRole('button', { name: '管理素材库 已改名子库', exact: true }).click()
  await page.getByLabel('移动素材库至', { exact: true }).selectOption('4')
  await expect(content.getByRole('button', { name: '打开素材库 已改名子库', exact: true })).toHaveCount(0)
  await content.getByRole('button', { name: '打开素材库 整理容器', exact: true }).click()
  await expect(content).toHaveCount(0)
  const structure = page.getByLabel('素材库结构管理', { exact: true })
  await expect(structure.getByRole('heading', { name: '整理容器', exact: true })).toBeVisible()
  await structure.getByRole('button', { name: '打开素材库 已改名子库', exact: true }).click()
  await expect(content.getByRole('button', { name: '打开素材库 三层素材库', exact: true })).toBeVisible()
  await expect(content.locator('.material-display-button').first()).toContainText('已改名子库的本库素材')
  expect(writes).toEqual([
    { command: 'rename_group', payload: expect.objectContaining({ id: 2, name: '已改名子库' }) },
    { command: 'copy_group', payload: expect.objectContaining({ id: 2 }) },
    { command: 'archive_group', payload: expect.objectContaining({ id: 100, archived: true }) },
    { command: 'move_material_group', payload: expect.objectContaining({ id: 2, parentGroupId: 4 }) },
  ])
})

test('switching an empty mixed library to container closes material editing and mixed mode restores its content entry', async ({ page }) => {
  const state = await openCategories(page, { groups: [{ id: 1, name: '空混合库', categoryId: 1, contentMode: 'mixed', itemCount: 0, enabledCount: 0 }] })
  state.data.items.splice(0)
  const modes: Array<Record<string, unknown>> = []
  await page.route('**/api/load_material_page', (route) => route.fulfill({ json: { items: [], total: 0, limit: 60, offset: 0, hasMore: false } }))
  await page.route('**/api/set_group_content_mode', async (route) => {
    const payload = route.request().postDataJSON() as Record<string, unknown>
    modes.push(payload)
    state.data.groups[0].contentMode = payload.contentMode as 'direct' | 'modules' | 'mixed'
    await route.fulfill({ json: { message: '形式已保存', groupId: 1, data: state.data } })
  })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const content = page.getByRole('dialog', { name: '素材库内容', exact: true })
  await content.getByRole('button', { name: '素材库形式', exact: true }).click()
  const mode = page.getByRole('dialog', { name: '素材库形式', exact: true })
  await mode.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('modules')
  await mode.getByRole('button', { name: '保存形式', exact: true }).click()
  await expect(mode).toHaveCount(0)
  await expect(content).toHaveCount(0)
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const structure = page.getByLabel('素材库结构管理', { exact: true })
  await structure.getByRole('button', { name: '管理当前素材库', exact: true }).click()
  await page.getByRole('menuitem', { name: '素材库形式', exact: true }).click()
  await mode.getByRole('combobox', { name: '素材库形式', exact: true }).selectOption('mixed')
  await mode.getByRole('button', { name: '保存形式', exact: true }).click()
  await expect(mode).toHaveCount(0)
  await structure.getByRole('button', { name: '查看本库素材与子库', exact: true }).click()
  await expect(content.getByRole('button', { name: '新建子素材库', exact: true })).toBeVisible()
  expect(modes.map(({ id, contentMode, expectedContentMode }) => ({ id, contentMode, expectedContentMode }))).toEqual([
    { id: 1, contentMode: 'modules', expectedContentMode: 'mixed' },
    { id: 1, contentMode: 'mixed', expectedContentMode: 'modules' },
  ])
  expect(modes.every((entry) => typeof entry.requestId === 'string' && entry.requestId.length > 0)).toBe(true)
})