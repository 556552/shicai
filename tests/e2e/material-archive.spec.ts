import { expect, test } from '@playwright/test'
import { openMaterialLibraryAction } from './material-library-actions'
import { openCategories } from './material-category-fixture'

test('archived libraries can be found and restored from the library workspace', async ({ page }) => {
  const state = await openCategories(page)
  let archived = true
  await page.route('**/api/load_archived_material_groups', async (route) => {
    await route.fulfill({ json: { items: archived ? [{ id: 90, name: '已归档课程', parentGroupId: null, parentName: null, parentArchived: false, contentMode: 'modules', archivedAt: '2026-11-05' }] : [], hasMore: false, nextBeforeId: null } })
  })
  await page.route('**/api/archive_group', async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ id: 90, archived: false })
    archived = false
    state.data.groups.push({ ...state.data.groups[0], id: 90, name: '已归档课程', contentMode: 'modules' })
    await route.fulfill({ json: { message: '素材库已取消归档', data: state.data } })
  })
  await openMaterialLibraryAction(page, '已归档')
  const dialog = page.getByRole('dialog', { name: '已归档素材库', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('已归档课程', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '恢复', exact: true }).click()
  await expect(dialog.getByText('暂无已归档素材库', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.locator('[data-material-group-id="90"]')).toBeVisible()
})

test('archive search and pages keep restoring parents separate from independently archived modules', async ({ page }, testInfo) => {
  const state = await openCategories(page)
  const rows = Array.from({ length: 35 }, (_, index) => ({ id: 100 + index, name: `归档资料 ${index + 1}`, parentGroupId: null as number | null, parentName: null as string | null, parentArchived: false, contentMode: 'direct', archivedAt: '2026-11-05' }))
  rows[34] = { ...rows[34], name: '单独归档模块', parentGroupId: 90, parentName: '父课程库', parentArchived: true }
  let failLoading = true
  const queries: Array<{ search?: string; beforeId?: number | null; limit?: number }> = []
  const restored: number[] = []
  await page.route('**/api/load_archived_material_groups', async (route) => {
    const query = route.request().postDataJSON() as typeof queries[number]
    queries.push(query)
    if (failLoading) return route.fulfill({ status: 503, json: { error: '暂时无法加载归档' } })
    const matching = rows.filter((group) => (!query.beforeId || group.id < query.beforeId) && (!query.search || group.name.includes(query.search))).sort((a, b) => b.id - a.id)
    const items = matching.slice(0, 30)
    await route.fulfill({ json: { items, hasMore: matching.length > items.length, nextBeforeId: matching.length > items.length ? items.at(-1)!.id : null } })
  })
  await page.route('**/api/archive_group', async (route) => {
    const payload = route.request().postDataJSON() as { id: number; archived: boolean }
    expect(payload.archived).toBe(false)
    restored.push(payload.id)
    if (payload.id === 90) rows[34].parentArchived = false
    else rows.splice(rows.findIndex((group) => group.id === payload.id), 1)
    await route.fulfill({ json: { message: '已恢复', data: state.data } })
  })
  await openMaterialLibraryAction(page, '已归档')
  const dialog = page.getByRole('dialog', { name: '已归档素材库', exact: true })
  await expect(dialog.getByRole('alert')).toContainText('暂时无法加载归档')
  failLoading = false
  await dialog.getByRole('button', { name: '重试', exact: true }).click()
  await expect(dialog.locator('article')).toHaveCount(30)
  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await dialog.getByRole('button', { name: '下一页', exact: true }).click()
  await expect(dialog.locator('article')).toHaveCount(5)
  expect(queries.at(-1)!.beforeId).toBe(105)
  await dialog.getByRole('searchbox', { name: '搜索已归档素材库' }).fill('单独归档模块')
  await expect(dialog.locator('article')).toHaveCount(1)
  await expect(dialog.getByText('第 1 页', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '先恢复父库', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '恢复', exact: true })).toBeVisible()
  expect(restored).toEqual([90])
  await expect(dialog.getByText('单独归档模块', { exact: true })).toBeVisible()
  if (process.env.ARCHIVE_VISUAL_CHECK) await page.screenshot({ path: `/tmp/shicai-fix-archive/archive-${testInfo.project.name}.png` })
  await dialog.getByRole('button', { name: '恢复', exact: true }).click()
  expect(restored).toEqual([90, 134])
  await expect(dialog.getByText('没有匹配的归档素材库', { exact: true })).toBeVisible()
})