import { expect, test } from '@playwright/test'
import { openCategories } from './material-category-fixture'
import { dismissGenerationNavigationScope, selectLibraryGenerationNavigationScope } from './generation-navigation-scope'

for (const mobile of [false, true]) {
  test(`指定素材跨页和搜索保留，取消不修改已应用范围 ${mobile ? '手机' : '桌面'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 })
    const state = await openCategories(page, { groups: [{ id: 1, name: '完整候选库', categoryId: 1, itemCount: 3, enabledCount: 3 }], settings: { generationSourceScope: { kind: 'group', categoryId: 1, groupId: 1 } } })
    const item = (id: number, value: string) => ({ id, groupId: 1, value, itemType: 'text', enabled: true, weight: 1, revision: 1, title: null, assetCount: 0, createdAt: '2026-11-04 10:00:00', updatedAt: '2026-11-04 10:00:00' })
    await page.route('**/api/load_material_page', async (route) => {
      const payload = route.request().postDataJSON() as { searchTerm?: string; offset?: number }
      const items = payload.searchTerm ? [] : payload.offset ? [item(103, '第三页候选')] : [item(101, '第一页候选'), item(102, '另一个候选')]
      await route.fulfill({ json: { items, total: payload.searchTerm ? 0 : 3, limit: 2, offset: payload.offset ?? 0, hasMore: !payload.searchTerm && !payload.offset } })
    })
    await (mobile ? page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }) : page.locator('.module-nav-generator')).click()
    await dismissGenerationNavigationScope(page)
    await page.getByRole('button', { name: '素材范围：全部可用素材', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '选择参与随机的素材', exact: true })
    await dialog.getByRole('checkbox', { name: /第一页候选/ }).check()
    await dialog.getByRole('button', { name: /继续加载候选/ }).click()
    await dialog.getByRole('checkbox', { name: /第三页候选/ }).check()
    await dialog.getByRole('searchbox').fill('未匹配')
    await expect(dialog.getByLabel('可选素材', { exact: true }).getByRole('checkbox')).toHaveCount(0)
    await dialog.getByRole('button', { name: '查看已选 2 条', exact: true }).click()
    await expect(dialog.getByLabel('已选素材', { exact: true }).getByRole('checkbox')).toHaveCount(2)
    await dialog.getByRole('button', { name: '应用素材范围', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => state.settingsWrites.at(-1)?.generationSourceScope).toMatchObject({ kind: 'group', groupId: 1, itemSelection: { mode: 'selected', itemIds: [101, 103] } })
    await page.getByRole('button', { name: '仅指定 2 条素材', exact: true }).click()
    await dialog.getByRole('button', { name: '清空选择', exact: true }).click()
    await expect(dialog.getByRole('button', { name: '应用素材范围', exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(page.getByRole('button', { name: '仅指定 2 条素材', exact: true })).toBeVisible()
  })
}

test('a category containing only module libraries can explicitly generate their complete material pool', async ({ page }, testInfo) => {
  const state = await openCategories(page, { groups: [
    { id: 10, name: '模块式父库', categoryId: 1, itemCount: 0, enabledCount: 0, contentMode: 'modules', parentGroupId: null },
    { id: 11, name: '模块叶子', categoryId: 1, itemCount: 1, enabledCount: 1, contentMode: 'direct', parentGroupId: 10 },
  ], settings: { generationSourceScope: { kind: 'group', groupId: 11, categoryId: 1 } } })
  await (testInfo.project.use.isMobile ? page.locator('.mobile-nav').getByRole('button', { name: '生成', exact: true }) : page.locator('.module-nav-generator')).click()
  const dialog = await selectLibraryGenerationNavigationScope(page)
  await dialog.getByRole('button', { name: '分类与自定义范围', exact: true }).click()
  await dialog.getByRole('button', { name: /使用整个大类/ }).click()
  const apply = dialog.getByRole('button', { name: '应用范围', exact: true })
  await expect(apply).toBeDisabled()
  await dialog.getByRole('checkbox', { name: '包含模块内素材', exact: true }).check()
  await expect(apply).toBeEnabled()
  await apply.click()
  await expect.poll(() => state.settingsWrites.findLast((entry) => entry.generationSourceScope)?.generationSourceScope).toMatchObject({ kind: 'category', categoryId: 1, includeModules: true })
})