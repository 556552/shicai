import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'

test('both batch move creation entries preserve selection on cancel and retry one atomic move', async ({ page }) => {
  const state = await openCategories(page, { groups: [
    { id: 1, name: '原素材库', categoryId: 1, itemCount: 1 },
    { id: 2, name: '其他素材库', categoryId: 1, itemCount: 0 },
  ] })
  const writes: Array<{ command: string; payload: Record<string, unknown> }> = []
  let attempts = 0
  await page.route(/\/api\/(create_group|move_items|move_items_to_new_group)$/, async (route) => {
    const command = new URL(route.request().url()).pathname.split('/').pop()!
    const payload = route.request().postDataJSON() as { ids: number[]; groupId: number; name: string }
    writes.push({ command, payload })
    if (command !== 'move_items_to_new_group') {
      await route.fulfill({ status: 422, json: { error: '必须原子创建并移动，不能分拆请求' } })
      return
    }
    attempts += 1
    if (attempts === 1) {
      await route.fulfill({ status: 422, json: { error: '模拟移动失败，请重试' } })
      return
    }
    for (const item of state.data.items) if (payload.ids.includes(item.id)) item.groupId = 3
    state.data.groups[0].itemCount = 0
    state.data.groups.push({ ...state.data.groups[0], id: 3, name: payload.name, itemCount: 1 })
    const items = state.data.items.filter((item) => item.groupId === payload.groupId)
    await route.fulfill({ json: { message: '素材已移动', movedCount: payload.ids.length, targetGroupId: 3,
      data: { ...state.data, items, materialPage: { total: items.length, limit: 60, offset: 0, hasMore: false } },
    } })
  })
  await page.route('**/api/load_material_page', async (route) => {
    const { groupId } = route.request().postDataJSON() as { groupId: number }
    const items = state.data.items.filter((item) => item.groupId === groupId)
    await route.fulfill({ json: { items, total: items.length, limit: 60, offset: 0, hasMore: false } })
  })
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click()
  const library = page.locator('.material-library-dialog')
  const selected = library.getByRole('checkbox', { name: '选择素材', exact: true })
  await selected.check()
  await library.getByRole('combobox', { name: '更多批量操作', exact: true }).selectOption('new')
  const create = page.getByRole('dialog', { name: '创建素材库', exact: true })
  const name = create.getByRole('textbox', { name: '新素材库名称', exact: true })
  await expect(name).toBeFocused()
  await name.fill('取消直接新建')
  await create.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
  await expect(selected).toBeChecked()
  expect(writes).toEqual([])

  await library.getByRole('button', { name: '移动到其他库', exact: true }).click()
  const move = page.getByRole('dialog', { name: '移动素材', exact: true })
  const target = move.getByRole('combobox', { name: '目标素材库', exact: true })
  await target.selectOption('2')
  await target.selectOption('new')
  // 子弹窗取消后回到原移动弹窗，目标选择与已选素材都不能丢失。
  await expect(page.locator('[data-batch-action="move"]')).toHaveCount(1)
  await name.fill('取消嵌套新建')
  await create.getByRole('button', { name: '取消', exact: true }).click()
  await expect(move).toBeVisible()
  await expect(target).toHaveValue('2')
  await expect(target).toBeFocused()
  await move.getByRole('button', { name: '取消', exact: true }).click()
  await expect(selected).toBeChecked()
  expect(writes).toEqual([])

  await library.getByRole('button', { name: '移动到其他库', exact: true }).click()
  await target.selectOption('new')
  await name.fill('批量移动新库')
  const submit = create.getByRole('button', { name: /^创建并移动/ })
  await submit.click()
  await expect(create.getByRole('alert')).toBeVisible()
  await expect(name).toHaveValue('批量移动新库')
  await expect(submit).toBeEnabled()
  await expect(library.locator('input[aria-label="选择素材"]')).toBeChecked()
  expect(writes).toHaveLength(1)
  await submit.click()
  await expect(page.locator('.material-library-create-dialog')).toHaveCount(0)
  await expect(page.locator('[data-batch-action="move"]')).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: '移动完成', exact: true })).toContainText('批量移动新库')
  expect(writes).toEqual([
    { command: 'move_items_to_new_group', payload: { ids: [1], groupId: 1, name: '批量移动新库' } },
    { command: 'move_items_to_new_group', payload: { ids: [1], groupId: 1, name: '批量移动新库' } },
  ])
  expect(state.data.groups.filter((group) => group.name === '批量移动新库')).toHaveLength(1)
})